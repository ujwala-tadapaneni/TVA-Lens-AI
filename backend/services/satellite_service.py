"""Real Google Earth Engine Sentinel-2 & Dynamic World acquisition and alignment pipeline."""

from __future__ import annotations

import logging
import math
from datetime import date, timedelta
from typing import Any

import numpy as np

import config
from services import earth_engine_service as ee_service

logger = logging.getLogger("terralens.satellite")

S2_BANDS = ["B2", "B3", "B4", "B8", "B11", "B12"]
DW_PROB_BANDS = [
    "water",
    "trees",
    "grass",
    "flooded_vegetation",
    "crops",
    "shrub_and_scrub",
    "built",
    "bare",
    "snow_and_ice",
]


def _compute_pixels_to_dict(ee: Any, image: Any, grid: dict[str, Any], band_names: list[str]) -> dict[str, np.ndarray]:
    """Fetch an aligned multi-band image from Earth Engine as float32 numpy arrays."""
    raw = ee.data.computePixels({
        "expression": image.select(band_names).unmask(-9999.0),
        "fileFormat": "NUMPY_NDARRAY",
        "grid": grid,
    })
    out: dict[str, np.ndarray] = {}
    if raw.dtype.names:
        for b in band_names:
            arr = raw[b].astype(np.float32)
            arr[arr <= -9998.0] = np.nan
            out[b] = arr
    else:
        arr = raw.astype(np.float32)
        arr[arr <= -9998.0] = np.nan
        out[band_names[0]] = arr
    return out


def _mask_s2_scl(image: Any) -> Any:
    """Mask Sentinel-2 no-data, saturated, cloud shadows, clouds, cirrus, and snow/ice."""
    scl = image.select("SCL")
    mask = (
        scl.neq(0)    # No data
        .And(scl.neq(1))   # Saturated / defective
        .And(scl.neq(3))   # Cloud shadow
        .And(scl.neq(8))   # Cloud medium probability
        .And(scl.neq(9))   # Cloud high probability
        .And(scl.neq(10))  # Thin cirrus
        .And(scl.neq(11))  # Snow / ice
    )
    return image.select(S2_BANDS).divide(10000.0).updateMask(mask)


def fetch_period_aligned_data(
    ee: Any,
    region: Any,
    grid: dict[str, Any],
    year: int,
    start_month: int = 1,
    end_month: int = 4,
    latest_available: bool = False,
) -> dict[str, Any]:
    """Fetch aligned Sentinel-2 reflectance median and Dynamic World probabilities for one period."""
    if latest_available:
        end = date.today() + timedelta(days=1)
        start = end - timedelta(days=120)
        start_date = start.isoformat()
        end_date = end.isoformat()
    else:
        start_date = f"{year}-{start_month:02d}-01"
        end_date = f"{year}-{end_month:02d}-01"

    s2_col = (
        ee.ImageCollection(ee_service.SENTINEL2_COLLECTION)
        .filterBounds(region)
        .filterDate(start_date, end_date)
    )
    s2_count = int(s2_col.size().getInfo())
    if s2_count == 0:
        raise RuntimeError(
            f"No Sentinel-2 scenes available for {start_date} to {end_date} (exclusive)."
        )

    s2_dates_info = s2_col.aggregate_array("system:time_start").sort().getInfo() or []
    s2_dates = sorted({
        date.fromtimestamp(float(ts) / 1000.0).isoformat()
        for ts in s2_dates_info
        if isinstance(ts, (int, float))
    })

    s2_masked = s2_col.map(_mask_s2_scl)
    s2_median = s2_masked.median()
    s2_obs_count = s2_masked.select("B4").count().rename("s2_obs")
    s2_arrays = _compute_pixels_to_dict(ee, s2_median.addBands(s2_obs_count), grid, [*S2_BANDS, "s2_obs"])

    dw_col = (
        ee.ImageCollection(ee_service.DYNAMIC_WORLD_COLLECTION)
        .filterBounds(region)
        .filterDate(start_date, end_date)
    )
    dw_count = int(dw_col.size().getInfo())
    if dw_count == 0:
        raise RuntimeError(
            f"No Dynamic World observations available for {start_date} to {end_date} (exclusive)."
        )

    dw_dates_info = dw_col.aggregate_array("system:time_start").sort().getInfo() or []
    dw_dates = sorted({
        date.fromtimestamp(float(ts) / 1000.0).isoformat()
        for ts in dw_dates_info
        if isinstance(ts, (int, float))
    })

    dw_mean = dw_col.select(DW_PROB_BANDS).mean()
    dw_obs_count = dw_col.select("label").count().rename("dw_obs")
    dw_arrays = _compute_pixels_to_dict(ee, dw_mean.addBands(dw_obs_count), grid, [*DW_PROB_BANDS, "dw_obs"])

    raw_probs = np.stack([dw_arrays[b].astype(np.float32) for b in DW_PROB_BANDS], axis=0)
    any_finite_prob = np.any(np.isfinite(raw_probs), axis=0)
    probs = np.where(np.isfinite(raw_probs), raw_probs, 0.0)
    prob_sum = np.sum(probs, axis=0)
    has_valid_probs = any_finite_prob & (prob_sum > 1e-6)

    top_prob = np.where(has_valid_probs, np.max(probs, axis=0), np.nan).astype(np.float32)
    # Never allow missing Dynamic World data to fall through argmax() to class 0 (water).
    cls_grid = np.where(has_valid_probs, np.argmax(probs, axis=0), 255).astype(np.uint8)
    s2_obs = np.nan_to_num(s2_arrays["s2_obs"], nan=0.0)
    dw_obs = np.nan_to_num(dw_arrays["dw_obs"], nan=0.0)

    # Valid pixel requires finite reflectance, at least 1 DW observation, and genuine probabilities.
    valid = (
        np.isfinite(s2_arrays["B4"])
        & np.isfinite(s2_arrays["B8"])
        & (dw_obs >= 1)
        & has_valid_probs
    )

    return {
        "year": year,
        "latest_available": latest_available,
        "start_date": start_date,
        "end_date_exclusive": end_date,
        "s2_scene_count": s2_count,
        "dw_scene_count": dw_count,
        "s2_acquisition_dates": s2_dates,
        "dw_acquisition_dates": dw_dates,
        "first_acquisition_date": s2_dates[0] if s2_dates else None,
        "last_acquisition_date": s2_dates[-1] if s2_dates else None,
        "bands": {b: s2_arrays[b] for b in S2_BANDS},
        "s2_obs": s2_obs,
        "dw_obs": dw_obs,
        "probs": probs,
        "top_prob": top_prob,
        "cls": cls_grid,
        "valid": valid,
    }


def acquire_earthengine_pair(
    bounds: dict[str, float],
    start_year: int,
    end_year: int,
    grid_size: int = config.GRID_SIZE,
    start_month: int = 1,
    end_month: int = 4,
    geometry: dict[str, Any] | None = None,
    latest_available: bool = False,
    latitude: float | None = None,
    longitude: float | None = None,
    radius_km: float | None = None,
) -> dict[str, Any]:
    """Acquire pixel-aligned historical and recent Sentinel-2 + Dynamic World arrays from GEE."""
    access = ee_service.check_earth_engine_access()
    if not access["connected"]:
        err = access.get("error") or {}
        raise ee_service.EarthEngineUnavailable(err.get("category", "unavailable"))

    import ee  # type: ignore

    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
    if geometry:
        region = ee.Geometry(geometry)
    else:
        if latitude is None or longitude is None or radius_km is None:
            raise ValueError("Radius selections require a center and radius.")
        region = ee.Geometry.Point([longitude, latitude]).buffer(radius_km * 1000.0)

    scale_x = (east - west) / float(grid_size)
    scale_y = -((north - south) / float(grid_size))
    grid = {
        "dimensions": {"width": grid_size, "height": grid_size},
        "affineTransform": {
            "scaleX": scale_x,
            "shearX": 0.0,
            "translateX": west,
            "shearY": 0.0,
            "scaleY": scale_y,
            "translateY": north,
        },
        "crsCode": "EPSG:4326",
    }

    before = fetch_period_aligned_data(ee, region, grid, start_year, start_month, end_month)
    after = fetch_period_aligned_data(
        ee,
        region,
        grid,
        end_year,
        start_month,
        end_month,
        latest_available=latest_available,
    )

    mean_lat = (south + north) / 2.0
    pixel_height_km = abs(scale_y) * 111.32
    pixel_width_km = abs(scale_x) * 111.32 * max(math.cos(math.radians(mean_lat)), 1e-6)
    pixel_area_km2 = pixel_width_km * pixel_height_km

    return {
        "source": "Google Earth Engine (COPERNICUS/S2_SR_HARMONIZED + GOOGLE/DYNAMICWORLD/V1)",
        "crs": "EPSG:4326",
        "grid": grid,
        "bounds": bounds,
        "pixel_area_km2": pixel_area_km2,
        "resolution_approx_m": round(math.sqrt(pixel_area_km2) * 1000.0, 2),
        "before": before,
        "after": after,
        "alignment": {
            "crs_matched": True,
            "dimensions_matched": True,
            "bounds_matched": True,
            "affine_origin": [west, north],
            "pixel_spacing_deg": [round(scale_x, 8), round(abs(scale_y), 8)],
            "width": grid_size,
            "height": grid_size,
            "note": (
                "Both periods are retrieved onto an identical EPSG:4326 grid via Earth Engine computePixels. "
                "Resampling 20m SWIR bands (B11/B12) to the output grid does not create new 10m spatial detail."
            ),
        },
    }
