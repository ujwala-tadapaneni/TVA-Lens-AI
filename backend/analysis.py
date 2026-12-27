"""Unified TerraLens AI analysis engine supporting both simulated and real Earth Engine modes."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import os
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image

import config
from config import (
    CACHE_DIR,
    DATA_DIR,
    DW_CLASSES,
    GRID_SIZE,
    LAYER_DESCRIPTIONS,
    MIN_CLASS_PROBABILITY,
    MIN_VALID_OBSERVATIONS,
    PIPELINE_VERSION,
)
from models import AnalyzeRequest
from services.earth_engine_service import EarthEngineUnavailable
from services.change_detection import (
    DW_CLASS_COLORS,
    assess_pixel_evidence,
    compute_full_change_analysis,
    render_class_map_png,
    render_overlay_png,
)
from services.spectral_indices import (
    compute_bsi,
    compute_mndwi,
    compute_ndbi,
    compute_ndvi,
    compute_ndwi,
    render_index_png,
    summarize_index,
)
from services.validation_service import generate_validation_samples_csv

# Legacy Mission 01 compatibility constants
VEGETATION = 1  # trees
URBAN = 6       # built
AGRICULTURE = 4 # crops
WATER = 0       # water
BARE_GROUND = 7 # bare
CLASS_NAMES = DW_CLASSES
_STATUS_IO_LOCK = threading.RLock()


def compute_bounds(req: AnalyzeRequest) -> dict[str, float]:
    """Compute [west, south, east, north] geographic bounds for the request."""
    if req.geometry and req.geometry.get("coordinates"):
        ring = req.geometry["coordinates"][0]
        lons = [float(p[0]) for p in ring]
        lats = [float(p[1]) for p in ring]
        return {
            "west": round(min(lons), 6),
            "south": round(min(lats), 6),
            "east": round(max(lons), 6),
            "north": round(max(lats), 6),
        }

    if req.radius_km is None:
        raise ValueError("radius_km is required when geometry is not provided")
    radius = req.radius_km
    if req.latitude is None or req.longitude is None:
        raise ValueError("latitude and longitude are required for a radius selection")
    angular_radius = radius / 6371.0088
    center_lat = math.radians(req.latitude)
    south = max(-math.pi / 2.0, center_lat - angular_radius)
    north = min(math.pi / 2.0, center_lat + angular_radius)
    if abs(center_lat) + angular_radius >= math.pi / 2.0:
        lon_delta = math.pi
    else:
        lon_delta = math.asin(
            min(1.0, math.sin(angular_radius) / max(math.cos(center_lat), 1e-12))
        )
    return {
        "west": round(req.longitude - math.degrees(lon_delta), 6),
        "south": round(math.degrees(south), 6),
        "east": round(req.longitude + math.degrees(lon_delta), 6),
        "north": round(math.degrees(north), 6),
    }


def compute_cache_key(req: AnalyzeRequest, mode: str) -> str:
    payload = {
        "mode": mode,
        "pipeline_version": PIPELINE_VERSION,
        "aoi_mask_version": 2,
        "lat": round(req.latitude, 5),
        "lon": round(req.longitude, 5),
        "radius_km": req.radius_km,
        "geometry": req.geometry,
        "start_year": req.start_year,
        "end_year": req.end_year,
        "start_month": req.start_month,
        "end_month": req.end_month,
        "min_prob": MIN_CLASS_PROBABILITY,
        "min_obs": MIN_VALID_OBSERVATIONS,
        "latest_available": req.latest_available,
    }
    raw = json.dumps(payload, sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def lookup_cached_analysis_id(cache_key: str, mode: str) -> Optional[str]:
    if not config.CACHE_ENABLED:
        return None
    cache_file = CACHE_DIR / f"{cache_key}.json"
    if not cache_file.exists():
        return None
    try:
        entry = json.loads(cache_file.read_text(encoding="utf-8"))
        aid = entry.get("analysis_id")
        if not aid or entry.get("mode") != mode:
            return None
        adir = DATA_DIR / aid
        if (adir / "results.json").exists() and (adir / "status.json").exists():
            st = read_status(adir)
            if st.get("status") == "completed":
                return str(aid)
    except Exception:
        return None
    return None


def _store_cache_mapping(cache_key: str, analysis_id: str, mode: str) -> None:
    if not config.CACHE_ENABLED:
        return
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    (CACHE_DIR / f"{cache_key}.json").write_text(
        json.dumps({"analysis_id": analysis_id, "mode": mode, "cached_at": datetime.now(timezone.utc).isoformat()}),
        encoding="utf-8",
    )


def compute_change_statistics(
    before: np.ndarray,
    after: np.ndarray,
    valid_mask: np.ndarray,
    uncertain_mask: np.ndarray,
    pixel_area_km2: float,
) -> dict[str, Any]:
    """Compatibility wrapper around compute_full_change_analysis."""
    return compute_full_change_analysis(
        before=before,
        after=after,
        valid_mask=valid_mask,
        uncertain_mask=uncertain_mask,
        pixel_area_km2=pixel_area_km2,
        apply_noise_filter=False,
    )


def _grid_centers(
    bounds: dict[str, float], size: int
) -> tuple[np.ndarray, np.ndarray]:
    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
    longitudes = west + (np.arange(size, dtype=np.float64) + 0.5) * (east - west) / size
    latitudes = north - (np.arange(size, dtype=np.float64) + 0.5) * (north - south) / size
    return np.meshgrid(longitudes, latitudes)


def _ring_mask(
    ring: list[list[float]], longitudes: np.ndarray, latitudes: np.ndarray
) -> np.ndarray:
    inside = np.zeros(longitudes.shape, dtype=bool)
    boundary = np.zeros(longitudes.shape, dtype=bool)
    for start, end in zip(ring, ring[1:]):
        x1, y1 = float(start[0]), float(start[1])
        x2, y2 = float(end[0]), float(end[1])
        cross = (longitudes - x1) * (y2 - y1) - (latitudes - y1) * (x2 - x1)
        boundary |= (
            (np.abs(cross) <= 1e-12)
            & (longitudes >= min(x1, x2) - 1e-12)
            & (longitudes <= max(x1, x2) + 1e-12)
            & (latitudes >= min(y1, y2) - 1e-12)
            & (latitudes <= max(y1, y2) + 1e-12)
        )
        crosses = (y1 > latitudes) != (y2 > latitudes)
        intersection_lon = x1 + (latitudes - y1) * (x2 - x1) / (
            (y2 - y1) if y2 != y1 else 1e-300
        )
        inside ^= crosses & (longitudes < intersection_lon)
    return inside | boundary


def _polygon_mask(
    geometry: dict[str, Any], bounds: dict[str, float], size: int
) -> np.ndarray:
    longitudes, latitudes = _grid_centers(bounds, size)
    rings = geometry["coordinates"]
    mask = _ring_mask(rings[0], longitudes, latitudes)
    for hole in rings[1:]:
        mask &= ~_ring_mask(hole, longitudes, latitudes)
    return mask


def _circle_mask(
    latitude: float,
    longitude: float,
    radius_km: float,
    bounds: dict[str, float],
    size: int,
) -> np.ndarray:
    longitudes, latitudes = _grid_centers(bounds, size)
    lat1 = np.radians(float(latitude))
    lat2 = np.radians(latitudes)
    delta_lat = lat2 - lat1
    delta_lon = np.radians((longitudes - float(longitude) + 180.0) % 360.0 - 180.0)
    haversine = (
        np.sin(delta_lat / 2.0) ** 2
        + np.cos(lat1) * np.cos(lat2) * np.sin(delta_lon / 2.0) ** 2
    )
    distance_km = 6371.0088 * 2.0 * np.arcsin(np.sqrt(np.clip(haversine, 0.0, 1.0)))
    return distance_km <= radius_km


def _selection_mask(
    req: AnalyzeRequest, bounds: dict[str, float], size: int
) -> np.ndarray:
    if req.geometry is not None:
        return _polygon_mask(req.geometry, bounds, size)
    if req.radius_km is None:
        raise ValueError("radius_km is required when geometry is not provided")
    if req.latitude is None or req.longitude is None:
        raise ValueError("latitude and longitude are required for a radius selection")
    return _circle_mask(req.latitude, req.longitude, req.radius_km, bounds, size)


def _circle_geometry(
    latitude: float, longitude: float, radius_km: float, steps: int = 64
) -> dict[str, Any]:
    angular_distance = radius_km / 6371.0088
    lat1 = math.radians(latitude)
    lon1 = math.radians(longitude)
    ring: list[list[float]] = []
    for index in range(steps):
        bearing = 2.0 * math.pi * index / steps
        lat2 = math.asin(
            math.sin(lat1) * math.cos(angular_distance)
            + math.cos(lat1) * math.sin(angular_distance) * math.cos(bearing)
        )
        lon2 = lon1 + math.atan2(
            math.sin(bearing) * math.sin(angular_distance) * math.cos(lat1),
            math.cos(angular_distance) - math.sin(lat1) * math.sin(lat2),
        )
        ring.append([math.degrees(lon2), math.degrees(lat2)])
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def _point_in_ring(longitude: float, latitude: float, ring: list[list[float]]) -> bool:
    inside = False
    for start, end in zip(ring, ring[1:]):
        x1, y1 = float(start[0]), float(start[1])
        x2, y2 = float(end[0]), float(end[1])
        cross = (longitude - x1) * (y2 - y1) - (latitude - y1) * (x2 - x1)
        if (
            abs(cross) <= 1e-12
            and min(x1, x2) - 1e-12 <= longitude <= max(x1, x2) + 1e-12
            and min(y1, y2) - 1e-12 <= latitude <= max(y1, y2) + 1e-12
        ):
            return True
        if (y1 > latitude) != (y2 > latitude):
            crossing_lon = x1 + (latitude - y1) * (x2 - x1) / (y2 - y1)
            if longitude < crossing_lon:
                inside = not inside
    return inside


def _point_in_selection(
    latitude: float, longitude: float, selection: dict[str, Any]
) -> bool:
    if selection["mode"] == "radius":
        lat1 = math.radians(float(selection["latitude"]))
        lat2 = math.radians(latitude)
        delta_lat = lat2 - lat1
        delta_lon = math.radians(
            (longitude - float(selection["longitude"]) + 180.0) % 360.0 - 180.0
        )
        haversine = (
            math.sin(delta_lat / 2.0) ** 2
            + math.cos(lat1)
            * math.cos(lat2)
            * math.sin(delta_lon / 2.0) ** 2
        )
        distance_km = 6371.0088 * 2.0 * math.asin(
            math.sqrt(min(1.0, max(0.0, haversine)))
        )
        return distance_km <= float(selection["radius_km"])

    rings = selection["geometry"]["coordinates"]
    return _point_in_ring(longitude, latitude, rings[0]) and not any(
        _point_in_ring(longitude, latitude, hole) for hole in rings[1:]
    )


def _seed_from_request(req: AnalyzeRequest) -> int:
    key = (
        f"{req.latitude:.6f}|{req.longitude:.6f}|{req.start_year}|"
        f"{req.end_year}|{req.radius_km}|{json.dumps(req.geometry, sort_keys=True)}"
    )
    return int(hashlib.sha256(key.encode("utf-8")).hexdigest()[:8], 16)


def _simulate_arrays(req: AnalyzeRequest, bounds: dict[str, float], size: int) -> dict[str, Any]:
    rng = np.random.default_rng(_seed_from_request(req))
    yy, xx = np.meshgrid(np.linspace(0.0, 1.0, size), np.linspace(0.0, 1.0, size), indexing="ij")

    valid = _selection_mask(req, bounds, size)

    cloud_patch = ((xx - 0.78) ** 2 + (yy - 0.22) ** 2) < 0.008
    valid = valid & ~cloud_patch & (rng.random((size, size)) > 0.015)

    field_a = np.sin(xx * 5.2 + rng.uniform(0, 2)) * np.cos(yy * 4.7 + rng.uniform(0, 2))
    field_b = np.sin((xx + yy) * 6.5) + 0.35 * rng.normal(0.0, 1.0, (size, size))

    before = np.full((size, size), 1, dtype=np.uint8)  # trees
    before[field_a < -0.25] = 4  # crops
    before[(field_a >= -0.25) & (field_a < -0.05)] = 2  # grass
    before[(xx > 0.62) & (yy > 0.55) & (field_b > -0.2)] = 6  # built
    before[((xx - 0.24) ** 2 + (yy - 0.72) ** 2) < 0.028] = 0  # water
    before[(field_b > 0.95) & (before != 0)] = 7  # bare

    after = before.copy()
    year_factor = min(1.0, max(0.15, (req.end_year - req.start_year) / 7.0))

    urban_growth = (
        (((xx - 0.68) ** 2 + (yy - 0.58) ** 2) < (0.04 + 0.05 * year_factor))
        | (((xx - 0.35) ** 2 + (yy - 0.32) ** 2) < (0.015 + 0.025 * year_factor))
    )
    after[urban_growth & np.isin(before, [1, 2, 4, 5])] = 6

    veg_clear = ((xx - 0.5) ** 2 + (yy - 0.22) ** 2) < (0.018 * year_factor + 0.006)
    after[veg_clear & np.isin(before, [1, 2])] = 7

    veg_regrow = ((xx - 0.18) ** 2 + (yy - 0.28) ** 2) < (0.012 * year_factor + 0.005)
    after[veg_regrow & np.isin(before, [7, 4])] = 1

    water_shrink = (((xx - 0.24) ** 2 + (yy - 0.72) ** 2) >= 0.017) & (before == 0)
    after[water_shrink] = 7

    water_expand = (((xx - 0.20) ** 2 + (yy - 0.80) ** 2) < 0.004) & (before != 0)
    after[water_expand] = 0

    # Synthetic spectral bands consistent with classes
    # [B2, B3, B4, B8, B11, B12]
    band_profiles = {
        0: (0.06, 0.11, 0.05, 0.03, 0.02, 0.02),  # water
        1: (0.03, 0.06, 0.04, 0.36, 0.16, 0.08),  # trees
        2: (0.05, 0.09, 0.07, 0.28, 0.21, 0.12),  # grass
        3: (0.04, 0.08, 0.06, 0.24, 0.14, 0.08),  # flooded_veg
        4: (0.05, 0.09, 0.08, 0.30, 0.22, 0.13),  # crops
        5: (0.06, 0.09, 0.09, 0.24, 0.25, 0.16),  # shrub
        6: (0.14, 0.16, 0.18, 0.22, 0.31, 0.26),  # built
        7: (0.15, 0.18, 0.22, 0.26, 0.34, 0.28),  # bare
        8: (0.60, 0.62, 0.62, 0.58, 0.15, 0.10),  # snow
    }

    def _synth_bands(cls_arr: np.ndarray) -> dict[str, np.ndarray]:
        names = ["B2", "B3", "B4", "B8", "B11", "B12"]
        bands = {n: np.zeros((size, size), dtype=np.float32) for n in names}
        for cid, prof in band_profiles.items():
            m = cls_arr == cid
            if not m.any():
                continue
            for idx, n in enumerate(names):
                bands[n][m] = prof[idx]
        for n in names:
            bands[n] = np.clip(bands[n] + rng.normal(0.0, 0.012, (size, size)).astype(np.float32), 0.001, 1.0)
            bands[n][~valid] = np.nan
        return bands

    top_prob_b = np.clip(0.72 + rng.normal(0.0, 0.10, (size, size)).astype(np.float32), 0.25, 0.99)
    top_prob_a = np.clip(0.72 + rng.normal(0.0, 0.10, (size, size)).astype(np.float32), 0.25, 0.99)
    obs_b = np.where(valid, rng.integers(3, 12, (size, size)), 0).astype(np.float32)
    obs_a = np.where(valid, rng.integers(3, 12, (size, size)), 0).astype(np.float32)

    mean_lat = (bounds["south"] + bounds["north"]) / 2.0
    h_km = (bounds["north"] - bounds["south"]) * 111.32
    w_km = (bounds["east"] - bounds["west"]) * 111.32 * max(math.cos(math.radians(mean_lat)), 1e-6)
    pixel_area_km2 = max(h_km * w_km, 1e-4) / float(size * size)

    return {
        "source": "Synthetic Simulation Engine (non-satellite demonstration data)",
        "crs": "EPSG:4326",
        "bounds": bounds,
        "pixel_area_km2": pixel_area_km2,
        "resolution_approx_m": round(math.sqrt(pixel_area_km2) * 1000.0, 2),
        "before": {
            "year": req.start_year,
            "start_date": f"{req.start_year}-{req.start_month:02d}-01",
            "end_date_exclusive": f"{req.start_year}-{req.end_month:02d}-01",
            "s2_scene_count": 0,
            "dw_scene_count": 0,
            "bands": _synth_bands(before),
            "s2_obs": obs_b,
            "dw_obs": obs_b,
            "top_prob": top_prob_b,
            "cls": before,
            "valid": valid,
        },
        "after": {
            "year": req.end_year,
            "start_date": f"{req.end_year}-{req.start_month:02d}-01",
            "end_date_exclusive": f"{req.end_year}-{req.end_month:02d}-01",
            "s2_scene_count": 0,
            "dw_scene_count": 0,
            "bands": _synth_bands(after),
            "s2_obs": obs_a,
            "dw_obs": obs_a,
            "top_prob": top_prob_a,
            "cls": after,
            "valid": valid,
        },
        "alignment": {
            "crs_matched": True,
            "dimensions_matched": True,
            "bounds_matched": True,
            "affine_origin": [bounds["west"], bounds["north"]],
            "width": size,
            "height": size,
            "note": "Synthetic arrays generated directly on an identical EPSG:4326 pixel grid.",
        },
    }


def _render_rgb_from_bands(
    bands: dict[str, np.ndarray],
    valid_mask: np.ndarray,
    selection_mask: np.ndarray | None = None,
) -> Image.Image:
    r = np.nan_to_num(bands["B4"], nan=0.0)
    g = np.nan_to_num(bands["B3"], nan=0.0)
    b = np.nan_to_num(bands["B2"], nan=0.0)
    rgb = np.stack([r, g, b], axis=-1)
    # Contrast stretch for Sentinel-2 surface reflectance
    rgb = np.clip((rgb / 0.30) * 255.0, 0, 255).astype(np.uint8)
    rgb[~valid_mask] = (18, 22, 30)
    if selection_mask is not None:
        rgba = np.dstack((rgb, selection_mask.astype(np.uint8) * 255))
        return Image.fromarray(rgba, mode="RGBA")
    return Image.fromarray(rgb, mode="RGB")


def _compute_hotspots_5x5(
    masks: dict[str, np.ndarray],
    valid_mask: np.ndarray,
    selection_mask: np.ndarray,
    bounds: dict[str, float],
    pixel_area_km2: float,
    size: int,
) -> list[dict[str, Any]]:
    tile_div = 5
    step = size // tile_div
    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
    lon_step = (east - west) / size
    lat_step = (north - south) / size

    categories = [
        "urban_expansion",
        "vegetation_loss",
        "tree_loss",
        "agricultural_loss",
        "water_loss",
        "water_gain",
        "vegetation_gain",
        "bare_change",
    ]

    candidates: list[dict[str, Any]] = []
    changed = masks["changed"] & selection_mask & valid_mask
    for r in range(tile_div):
        for c in range(tile_div):
            r0 = r * step
            r1 = (r + 1) * step if r < tile_div - 1 else size
            c0 = c * step
            c1 = (c + 1) * step if c < tile_div - 1 else size

            tile_selection = selection_mask[r0:r1, c0:c1]
            tile_total = int(tile_selection.sum())
            if tile_total == 0:
                continue
            tile_valid = int(valid_mask[r0:r1, c0:c1].sum())
            tile_mask = changed[r0:r1, c0:c1]
            tile_changed = int(tile_mask.sum())
            if tile_valid == 0 or tile_changed == 0:
                continue

            cat_counts = {cat: int(masks[cat][r0:r1, c0:c1].sum()) for cat in categories}
            dominant = max(cat_counts, key=lambda k: cat_counts[k])
            t_west = round(west + c0 * lon_step, 6)
            t_east = round(west + c1 * lon_step, 6)
            t_north = round(north - r0 * lat_step, 6)
            t_south = round(north - r1 * lat_step, 6)
            area_km2 = round(tile_changed * pixel_area_km2, 4)
            valid_km2 = round(tile_valid * pixel_area_km2, 4)
            coverage_pct = round((tile_valid / tile_total) * 100.0, 2)
            changed_pct = round((tile_changed / tile_valid) * 100.0, 2)

            footprint_parts: list[list[list[list[float]]]] = []
            for local_row in range(r1 - r0):
                selected_row = tile_mask[local_row]
                edges = np.diff(
                    np.pad(selected_row.astype(np.int8), (1, 1), constant_values=0)
                )
                starts = np.flatnonzero(edges == 1)
                ends = np.flatnonzero(edges == -1)
                absolute_row = r0 + local_row
                cell_north = north - absolute_row * (north - south) / size
                cell_south = north - (absolute_row + 1) * (north - south) / size
                for start, end in zip(starts, ends):
                    cell_west = west + (c0 + int(start)) * (east - west) / size
                    cell_east = west + (c0 + int(end)) * (east - west) / size
                    footprint_parts.append([[
                        [cell_west, cell_south],
                        [cell_east, cell_south],
                        [cell_east, cell_north],
                        [cell_west, cell_north],
                        [cell_west, cell_south],
                    ]])

            # The arithmetic centroid can fall in a gap or outside a concave AOI.
            # Anchor the marker on the nearest measured changed pixel instead.
            rows, cols = np.nonzero(tile_mask)
            nearest = np.argmin((rows - rows.mean()) ** 2 + (cols - cols.mean()) ** 2)
            center_lat = north - (r0 + float(rows[nearest]) + 0.5) * lat_step
            center_lon = west + (c0 + float(cols[nearest]) + 0.5) * lon_step
            footprint: dict[str, Any]
            if len(footprint_parts) == 1:
                footprint = {
                    "type": "Polygon",
                    "coordinates": footprint_parts[0],
                }
            else:
                footprint = {
                    "type": "MultiPolygon",
                    "coordinates": footprint_parts,
                }

            candidates.append({
                "center_lat": round(center_lat, 6),
                "center_lon": round(center_lon, 6),
                "bounds": {"west": t_west, "south": t_south, "east": t_east, "north": t_north},
                "geometry": footprint,
                "total_area_km2": round(tile_total * pixel_area_km2, 4),
                "valid_area_km2": valid_km2,
                "changed_area_km2": area_km2,
                "changed_percent": changed_pct,
                "changed_pixels": tile_changed,
                "coverage_pct": coverage_pct,
                "insufficient_observation": coverage_pct < 20.0,
                "vegetation_loss_km2": round(cat_counts["vegetation_loss"] * pixel_area_km2, 4),
                "urban_expansion_km2": round(cat_counts["urban_expansion"] * pixel_area_km2, 4),
                "water_loss_km2": round(cat_counts["water_loss"] * pixel_area_km2, 4),
                "agricultural_loss_km2": round(cat_counts["agricultural_loss"] * pixel_area_km2, 4),
                "dominant_change": dominant,
            })

    candidates.sort(key=lambda x: x["changed_area_km2"], reverse=True)
    hotspots: list[dict[str, Any]] = []
    for idx, item in enumerate(candidates[:8], start=1):
        priority = "high" if idx <= 2 else ("medium" if idx <= 5 else "low")
        hotspots.append({
            "rank": idx,
            "hotspot_id": f"HS-{idx:02d}",
            "severity": priority,
            "review_priority": priority,
            **item,
        })
    return hotspots


def _build_environmental_assessment(metrics: dict[str, Any], req: AnalyzeRequest, mode: str) -> dict[str, Any]:
    observations = [
        f"Unique changed area: {metrics['changed_area_km2']:.4f} km^2 ({metrics['changed_area_ha']:.2f} ha) "
        f"out of {metrics['valid_area_km2']:.4f} km^2 valid analyzed area.",
        f"Vegetation loss: {metrics['vegetation_loss_km2']:.4f} km^2; Tree cover loss: {metrics['tree_loss_km2']:.4f} km^2.",
        f"Urban/built-up expansion: {metrics['urban_expansion_km2']:.4f} km^2.",
        f"Water loss: {metrics['water_loss_km2']:.4f} km^2; Water gain: {metrics['water_gain_km2']:.4f} km^2.",
    ]
    implications = []
    if metrics["urban_expansion_km2"] > 0.05:
        implications.append("Increased impervious surface may alter local runoff and surface heat retention.")
    if metrics["vegetation_loss_km2"] > 0.05:
        implications.append("Vegetation reduction may reduce local shading, habitat connectivity, and canopy cover.")
    if metrics["water_loss_km2"] > 0.01:
        implications.append("Reduced surface water extent may indicate seasonal variation, encroachment, or drying.")
    if not implications:
        implications.append("No major environmental pressure signals exceeded screening thresholds.")

    return {
        "mode": mode,
        "location": req.location,
        "observed_transformations": observations,
        "potential_implications": implications,
        "recommended_investigations": [
            "Prioritize top-ranked change hotspots for high-resolution imagery or field verification.",
            "Complete manual reference annotation to quantify actual classification precision and recall.",
        ],
        "disclaimer": (
            "Satellite-derived detections indicate potential land-cover changes and do not confirm "
            "illegal construction, exact carbon emissions, or exact biodiversity loss."
        ),
    }


def read_status(analysis_dir: Path) -> dict[str, Any]:
    with _STATUS_IO_LOCK:
        return json.loads((analysis_dir / "status.json").read_text(encoding="utf-8"))


def write_status(analysis_dir: Path, payload: dict[str, Any]) -> None:
    analysis_dir.mkdir(parents=True, exist_ok=True)
    status_file = analysis_dir / "status.json"
    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=analysis_dir,
            prefix=".status-",
            suffix=".tmp",
            delete=False,
        ) as temporary_file:
            temporary_path = Path(temporary_file.name)
            json.dump(payload, temporary_file, indent=2)
        with _STATUS_IO_LOCK:
            os.replace(temporary_path, status_file)
    finally:
        if temporary_path is not None and temporary_path.exists():
            temporary_path.unlink()


def run_analysis(analysis_id: str, req: AnalyzeRequest, mode: str | None = None) -> None:
    """Execute full analysis pipeline in the explicitly selected mode (no silent fallback)."""
    active_mode = (mode or config.DATA_MODE).strip().lower()
    analysis_dir = DATA_DIR / analysis_id
    analysis_dir.mkdir(parents=True, exist_ok=True)
    t_start = time.perf_counter()

    try:
        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "Acquiring imagery",
            "progress": 10,
            "mode": active_mode,
        })

        bounds = compute_bounds(req)
        size = GRID_SIZE
        selection_mask = _selection_mask(req, bounds, size)

        if active_mode == "earthengine":
            from services.satellite_service import acquire_earthengine_pair

            acquired = acquire_earthengine_pair(
                bounds=bounds,
                start_year=req.start_year,
                end_year=req.end_year,
                grid_size=size,
                start_month=req.start_month,
                end_month=req.end_month,
                geometry=req.geometry,
                latitude=req.latitude,
                longitude=req.longitude,
                radius_km=req.radius_km,
                latest_available=req.latest_available,
            )
        elif active_mode == "simulated":
            acquired = _simulate_arrays(req, bounds, size)
        else:
            raise ValueError(f"Unsupported data mode: {active_mode!r}")

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "Computing spectral indices",
            "progress": 35,
            "mode": active_mode,
        })

        b_data = acquired["before"]
        a_data = acquired["after"]
        before_cls = b_data["cls"]
        after_cls = a_data["cls"]
        common_valid = b_data["valid"] & a_data["valid"] & selection_mask

        uncertain_mask = common_valid & (
            (b_data["top_prob"] < MIN_CLASS_PROBABILITY)
            | (a_data["top_prob"] < MIN_CLASS_PROBABILITY)
            | (b_data["dw_obs"] < MIN_VALID_OBSERVATIONS)
            | (a_data["dw_obs"] < MIN_VALID_OBSERVATIONS)
        )

        # RGB previews
        _render_rgb_from_bands(
            b_data["bands"], common_valid, selection_mask
        ).save(analysis_dir / "before.png", format="PNG")
        _render_rgb_from_bands(
            a_data["bands"], common_valid, selection_mask
        ).save(analysis_dir / "after.png", format="PNG")

        # Class maps
        render_class_map_png(before_cls, common_valid).save(analysis_dir / "before_classes.png", format="PNG")
        render_class_map_png(after_cls, common_valid).save(analysis_dir / "after_classes.png", format="PNG")

        # Spectral indices
        ndvi_b = compute_ndvi(b_data["bands"]["B8"], b_data["bands"]["B4"], common_valid)
        ndvi_a = compute_ndvi(a_data["bands"]["B8"], a_data["bands"]["B4"], common_valid)
        ndvi_diff = ndvi_a - ndvi_b

        ndwi_b = compute_ndwi(b_data["bands"]["B3"], b_data["bands"]["B8"], common_valid)
        ndwi_a = compute_ndwi(a_data["bands"]["B3"], a_data["bands"]["B8"], common_valid)

        ndbi_b = compute_ndbi(b_data["bands"]["B11"], b_data["bands"]["B8"], common_valid)
        ndbi_a = compute_ndbi(a_data["bands"]["B11"], a_data["bands"]["B8"], common_valid)

        mndwi_b = compute_mndwi(b_data["bands"]["B3"], b_data["bands"]["B11"], common_valid)
        mndwi_a = compute_mndwi(a_data["bands"]["B3"], a_data["bands"]["B11"], common_valid)

        bsi_b = compute_bsi(
            b_data["bands"]["B2"], b_data["bands"]["B4"], b_data["bands"]["B8"], b_data["bands"]["B11"], common_valid
        )
        bsi_a = compute_bsi(
            a_data["bands"]["B2"], a_data["bands"]["B4"], a_data["bands"]["B8"], a_data["bands"]["B11"], common_valid
        )

        render_index_png(ndvi_b, common_valid, "ndvi").save(analysis_dir / "before_ndvi.png", format="PNG")
        render_index_png(ndvi_a, common_valid, "ndvi").save(analysis_dir / "after_ndvi.png", format="PNG")
        render_index_png(ndvi_diff, common_valid, "ndvi_diff").save(analysis_dir / "ndvi_difference.png", format="PNG")
        render_index_png(ndwi_b, common_valid, "ndwi").save(analysis_dir / "before_ndwi.png", format="PNG")
        render_index_png(ndwi_a, common_valid, "ndwi").save(analysis_dir / "after_ndwi.png", format="PNG")
        render_index_png(ndbi_b, common_valid, "ndbi").save(analysis_dir / "before_ndbi.png", format="PNG")
        render_index_png(ndbi_a, common_valid, "ndbi").save(analysis_dir / "after_ndbi.png", format="PNG")

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "Detecting land transformations",
            "progress": 65,
            "mode": active_mode,
        })

        change = compute_full_change_analysis(
            before=before_cls,
            after=after_cls,
            valid_mask=common_valid,
            uncertain_mask=uncertain_mask,
            pixel_area_km2=acquired["pixel_area_km2"],
            apply_noise_filter=True,
            selection_mask=selection_mask,
        )
        masks = change["masks"]
        metrics = change["metrics"]

        for layer_key in (
            "vegetation_loss",
            "vegetation_gain",
            "urban_expansion",
            "water_loss",
            "water_gain",
            "agricultural_loss",
            "agricultural_gain",
            "bare_change",
            "bare_ground_changes",
            "tree_loss",
            "tree_gain",
            "changed",
            "uncertain",
        ):
            fname = LAYER_DESCRIPTIONS[layer_key][0]
            render_overlay_png(masks[layer_key], layer_key).save(analysis_dir / fname, format="PNG")

        np.savez_compressed(
            analysis_dir / "pixels.npz",
            before=before_cls,
            after=after_cls,
            valid=common_valid,
            selected=selection_mask,
            changed=masks["changed"],
            uncertain=masks["uncertain"],
            top_prob_before=b_data["top_prob"],
            top_prob_after=a_data["top_prob"],
            dw_obs_before=b_data["dw_obs"],
            dw_obs_after=a_data["dw_obs"],
            ndvi_before=ndvi_b,
            ndvi_after=ndvi_a,
            ndwi_before=ndwi_b,
            ndwi_after=ndwi_a,
            ndbi_before=ndbi_b,
            ndbi_after=ndbi_a,
            mndwi_before=mndwi_b,
            mndwi_after=mndwi_a,
            bsi_before=bsi_b,
            bsi_after=bsi_a,
        )

        # Stratified ~100-sample reference validation CSV aligned to final retained change mask
        confident_mask = common_valid & ~uncertain_mask
        generate_validation_samples_csv(
            analysis_id=analysis_id,
            before_cls=before_cls,
            after_cls=after_cls,
            valid_mask=common_valid,
            bounds=bounds,
            target_samples=100,
            changed_mask=masks["changed"],
            confident_mask=confident_mask,
        )

        # Significant spectral shifts inside unchanged classes (seasonal/degradation indicator, NOT categorical change)
        unchanged_confident = confident_mask & ~masks["changed"]
        spectral_only_change = (
            unchanged_confident
            & np.isfinite(ndvi_diff)
            & (np.abs(ndvi_diff) >= 0.15)
        )
        spectral_only_pixels = int(spectral_only_change.sum())
        spectral_only_area_m2 = round(spectral_only_pixels * acquired["pixel_area_km2"] * 1_000_000.0, 2)

        # Automatic data quality diagnostics (distinct from independent reference validation)
        def _mean_finite(arr: np.ndarray, mask: np.ndarray) -> float | None:
            vals = arr[mask & np.isfinite(arr)]
            return round(float(np.mean(vals)), 4) if vals.size > 0 else None

        data_quality = {
            "status": (
                "insufficient_data"
                if change["invariants"]["confident_pixels"] == 0
                else ("limited" if metrics["valid_coverage_pct"] < 50.0 else "good")
            ),
            "valid_coverage_pct": metrics["valid_coverage_pct"],
            "uncertain_pct": metrics.get("uncertain_pct"),
            "mean_confidence_before": _mean_finite(b_data["top_prob"], common_valid),
            "mean_confidence_after": _mean_finite(a_data["top_prob"], common_valid),
            "mean_s2_obs_before": _mean_finite(b_data["s2_obs"], common_valid),
            "mean_s2_obs_after": _mean_finite(a_data["s2_obs"], common_valid),
            "mean_dw_obs_before": _mean_finite(b_data["dw_obs"], common_valid),
            "mean_dw_obs_after": _mean_finite(a_data["dw_obs"], common_valid),
            "alignment_ok": bool(
                acquired["alignment"].get("crs_matched")
                and acquired["alignment"].get("dimensions_matched")
                and acquired["alignment"].get("bounds_matched")
            ),
            "area_invariants_ok": bool(
                change["invariants"]["valid_plus_excluded_equals_total"]
                and change["invariants"]["confident_plus_uncertain_equals_valid"]
                and change["invariants"]["changed_plus_unchanged_equals_confident"]
            ),
            "matrix_consistent": bool(change["invariants"]["matrix_total_equals_valid"]),
            "spectral_only_change_pixels": spectral_only_pixels,
            "spectral_only_change_area_m2": spectral_only_area_m2,
            "note": (
                "Automatic data quality checks verify coverage, alignment, and internal math consistency. "
                "They are NOT independently measured model accuracy."
            ),
        }

        grid_meta = {
            "analysis_id": analysis_id,
            "grid_size": size,
            "pixel_area_km2": round(acquired["pixel_area_km2"], 8),
            "resolution_approx_m": acquired["resolution_approx_m"],
            "crs": acquired["crs"],
            "bounds": bounds,
            "selection": {
                "mode": "polygon" if req.geometry is not None else "radius",
                "geometry": req.geometry
                if req.geometry is not None
                else _circle_geometry(
                    req.latitude, req.longitude, req.radius_km
                ),
            },
            "alignment": acquired["alignment"],
        }
        (analysis_dir / "grid.json").write_text(json.dumps(grid_meta, indent=2), encoding="utf-8")

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "Ranking hotspots and generating insights",
            "progress": 85,
            "mode": active_mode,
        })

        hotspots = _compute_hotspots_5x5(
            masks,
            common_valid,
            selection_mask,
            bounds,
            acquired["pixel_area_km2"],
            size,
        )
        (analysis_dir / "hotspots.json").write_text(
            json.dumps({"analysis_id": analysis_id, "mode": active_mode, "grid": "5x5", "hotspots": hotspots}, indent=2),
            encoding="utf-8",
        )

        # Build layers payload with Mission 01 + Section 25 fields
        layers_dict: dict[str, Any] = {}
        for key, (fname, label, hex_color) in LAYER_DESCRIPTIONS.items():
            area_val = change["area_breakdown"].get(key, {}).get("area_km2")
            layers_dict[key] = {
                "type": key,
                "label": label,
                "filename": fname,
                "url": f"/outputs/{analysis_id}/{fname}",
                "color": hex_color,
                "area_km2": area_val,
            }

        layers_payload = {
            "analysis_id": analysis_id,
            "mode": active_mode,
            "bounds": bounds,
            "bbox": [bounds["west"], bounds["south"], bounds["east"], bounds["north"]],
            "maplibre_coordinates": [
                [bounds["west"], bounds["north"]],
                [bounds["east"], bounds["north"]],
                [bounds["east"], bounds["south"]],
                [bounds["west"], bounds["south"]],
            ],
            "layers": layers_dict,
        }
        (analysis_dir / "layers.json").write_text(json.dumps(layers_payload, indent=2), encoding="utf-8")

        spectral_summary = {
            "ndvi": {
                "before": summarize_index(ndvi_b, common_valid),
                "after": summarize_index(ndvi_a, common_valid),
                "difference": summarize_index(ndvi_diff, common_valid),
            },
            "ndwi": {
                "before": summarize_index(ndwi_b, common_valid),
                "after": summarize_index(ndwi_a, common_valid),
            },
            "ndbi": {
                "before": summarize_index(ndbi_b, common_valid),
                "after": summarize_index(ndbi_a, common_valid),
            },
            "mndwi": {
                "before": summarize_index(mndwi_b, common_valid),
                "after": summarize_index(mndwi_a, common_valid),
            },
            "bsi": {
                "before": summarize_index(bsi_b, common_valid),
                "after": summarize_index(bsi_a, common_valid),
            },
        }

        limitations = [
            "Dynamic World V1 is a pretrained external model, not independently labelled ground-truth reference data.",
            "Model class probabilities are not measured classification accuracy; complete manual validation via labels.csv.",
            "Resampling 20m SWIR bands (B11/B12) onto the output grid does not create new 10m spatial detail.",
        ]
        if active_mode == "simulated":
            limitations.insert(0, "Simulated mode uses synthetic pixel grids rather than live satellite scenes.")
            limitations.insert(1, "Do not interpret simulated outputs as real-world geographical evidence.")

        duration_s = round(time.perf_counter() - t_start, 3)
        metadata = {
            "analysis_id": analysis_id,
            "mode": active_mode,
            "pipeline_version": PIPELINE_VERSION,
            "source": acquired["source"],
            "latest_available": req.latest_available,
            "crs": acquired["crs"],
            "bounds": bounds,
            "resolution_approx_m": acquired["resolution_approx_m"],
            "width": size,
            "height": size,
            "before_period": {
                "start_date": b_data["start_date"],
                "end_date_exclusive": b_data["end_date_exclusive"],
                "s2_scene_count": b_data["s2_scene_count"],
                "dw_scene_count": b_data["dw_scene_count"],
                "first_acquisition_date": b_data.get("first_acquisition_date"),
                "last_acquisition_date": b_data.get("last_acquisition_date"),
            },
            "after_period": {
                "start_date": a_data["start_date"],
                "end_date_exclusive": a_data["end_date_exclusive"],
                "s2_scene_count": a_data["s2_scene_count"],
                "dw_scene_count": a_data["dw_scene_count"],
                "first_acquisition_date": a_data.get("first_acquisition_date"),
                "last_acquisition_date": a_data.get("last_acquisition_date"),
            },
            "data_quality": data_quality,
            "thresholds": {
                "min_class_probability": MIN_CLASS_PROBABILITY,
                "min_valid_observations": MIN_VALID_OBSERVATIONS,
            },
            "alignment": acquired["alignment"],
            "invariants": change["invariants"],
            "processing_duration_seconds": duration_s,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        (analysis_dir / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")

        env_assessment = _build_environmental_assessment(metrics, req, active_mode)
        if change["invariants"]["confident_pixels"] == 0:
            summary = (
                f"Insufficient reliable observations for {req.location} ({req.start_year}-{req.end_year}): "
                f"0 confident pixels remained after cloud masking and confidence filtering "
                f"(valid={change['invariants']['valid_pixels']}, uncertain={change['invariants']['uncertain_pixels']})."
            )
        else:
            summary = (
                f"{'Simulated' if active_mode == 'simulated' else 'Satellite (Earth Engine)'} analysis for "
                f"{req.location} ({req.start_year}-{req.end_year}) detected {metrics['changed_area_km2']:.4f} km^2 "
                f"({metrics['changed_area_m2']:.0f} m^2) of unique land transformation across "
                f"{metrics['confident_area_km2']:.4f} km^2 of confident analyzed area. "
                f"Primary drivers include {metrics['urban_expansion_km2']:.4f} km^2 of urban expansion "
                f"and {metrics['vegetation_loss_km2']:.4f} km^2 of vegetation loss."
            )

        # Preserve Mission 01 keys AND include Section 25 frontend compatibility keys
        results_payload = {
            "analysis_id": analysis_id,
            "status": "completed",
            "mode": active_mode,
            "source": acquired["source"],
            "location": req.location,
            "latitude": req.latitude,
            "longitude": req.longitude,
            "start_year": req.start_year,
            "end_year": req.end_year,
            "radius_km": req.radius_km,
            "analysis_selection": {
                "mode": "polygon" if req.geometry is not None else "radius",
                "geometry": req.geometry
                if req.geometry is not None
                else _circle_geometry(
                    req.latitude, req.longitude, req.radius_km
                ),
                "latitude": req.latitude,
                "longitude": req.longitude,
                "radius_km": req.radius_km,
                "area_km2": metrics["total_area_km2"],
            },
            "latest_available": req.latest_available,
            "before_period": {
                "start_date": b_data["start_date"],
                "end_date_exclusive": b_data["end_date_exclusive"],
            },
            "after_period": {
                "start_date": a_data["start_date"],
                "end_date_exclusive": a_data["end_date_exclusive"],
                "s2_scene_count": a_data["s2_scene_count"],
            },
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "processing_duration_seconds": duration_s,
            "validation_status": "pending",
            # Top-level Section 25 compatibility fields
            "total_area_km2": metrics["total_area_km2"],
            "valid_area_km2": metrics["valid_area_km2"],
            "changed_area_km2": metrics["changed_area_km2"],
            "vegetation_loss_km2": metrics["vegetation_loss_km2"],
            "vegetation_gain_km2": metrics["vegetation_gain_km2"],
            "urban_expansion_km2": metrics["urban_expansion_km2"],
            "water_loss_km2": metrics["water_loss_km2"],
            "water_gain_km2": metrics["water_gain_km2"],
            "agricultural_loss_km2": metrics["agricultural_loss_km2"],
            "valid_percent": metrics["valid_coverage_pct"],
            "land_cover_before": change["land_cover_distribution"]["before"],
            "land_cover_after": change["land_cover_distribution"]["after"],
            "transition_matrix_km2": change["transformation_matrix"],
            "limitations": limitations,
            # Structured Mission 01 + expanded scientific fields
            "metrics": metrics,
            "area_breakdown": change["area_breakdown"],
            "land_cover_distribution": change["land_cover_distribution"],
            "net_change": change["net_change"],
            "specific_transitions_km2": change["specific_transitions_km2"],
            "transformation_matrix": change["transformation_matrix"],
            "transition_matrix_ha": change["transition_matrix_ha"],
            "transition_matrix_pixels": change["transition_matrix_pixels"],
            "transition_matrix_pct": change["transition_matrix_pct"],
            "spectral_summary": spectral_summary,
            "invariants": change["invariants"],
            "data_quality": data_quality,
            "stage_counts": {
                "selected_pixels": change["invariants"]["selected_pixels"],
                "valid_pixels": change["invariants"]["valid_pixels"],
                "excluded_pixels": change["invariants"]["excluded_pixels"],
                "uncertain_pixels": change["invariants"]["uncertain_pixels"],
                "confident_pixels": change["invariants"]["confident_pixels"],
                "raw_changed_pixels": change["invariants"]["raw_changed_pixels"],
                "filtered_out_pixels": change["invariants"]["filtered_out_pixels"],
                "retained_changed_pixels": change["invariants"]["retained_changed_pixels"],
                "unchanged_pixels": change["invariants"]["unchanged_pixels"],
            },
            "environmental_assessment": env_assessment,
            "summary": summary,
            "dataset_limitations": limitations,
        }
        (analysis_dir / "results.json").write_text(json.dumps(results_payload, indent=2), encoding="utf-8")

        cache_key = compute_cache_key(req, active_mode)
        _store_cache_mapping(cache_key, analysis_id, active_mode)

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "completed",
            "stage": "Completed",
            "progress": 100,
            "mode": active_mode,
        })
    except Exception as exc:
        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "failed",
            "stage": "Failed",
            "progress": 100,
            "mode": active_mode,
            "error": str(exc),
            "error_code": exc.category if isinstance(exc, EarthEngineUnavailable) else "analysis_failed",
        })


def run_simulated_analysis(analysis_id: str, req: AnalyzeRequest) -> None:
    """Compatibility helper for Mission 01 callers."""
    run_analysis(analysis_id, req, mode="simulated")


def inspect_pixel(analysis_id: str, lat: float, lon: float) -> dict[str, Any]:
    """Return explainable pixel-level land cover, probabilities, spectral indices, and evidence."""
    analysis_dir = DATA_DIR / analysis_id
    grid_meta = json.loads((analysis_dir / "grid.json").read_text(encoding="utf-8"))
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    bounds = grid_meta["bounds"]
    size = int(grid_meta["grid_size"])

    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
    if not (west <= lon <= east and south <= lat <= north):
        raise ValueError(
            f"Coordinates ({lat}, {lon}) are outside analysis bounds "
            f"[{west}, {south}, {east}, {north}]"
        )
    selection = results.get("analysis_selection")
    if selection is not None and not _point_in_selection(lat, lon, selection):
        raise ValueError("Coordinates are outside the analyzed AOI.")

    col = min(size - 1, max(0, int((lon - west) / max(east - west, 1e-9) * size)))
    row = min(size - 1, max(0, int((north - lat) / max(north - south, 1e-9) * size)))

    def _safe_f(val: Any) -> Optional[float]:
        f = float(val)
        return round(f, 4) if math.isfinite(f) else None

    with np.load(analysis_dir / "pixels.npz") as data:
        if "selected" in data and not bool(data["selected"][row, col]):
            raise ValueError(
                "This pixel center falls outside the rasterized analyzed AOI."
            )
        before_cls = int(data["before"][row, col])
        after_cls = int(data["after"][row, col])
        is_valid = bool(data["valid"][row, col])
        is_changed = bool(data["changed"][row, col])
        is_uncertain = bool(data["uncertain"][row, col])
        tp_b = _safe_f(data["top_prob_before"][row, col]) if "top_prob_before" in data else None
        tp_a = _safe_f(data["top_prob_after"][row, col]) if "top_prob_after" in data else None
        obs_b = int(data["dw_obs_before"][row, col]) if "dw_obs_before" in data else None
        obs_a = int(data["dw_obs_after"][row, col]) if "dw_obs_after" in data else None
        ndvi_b = _safe_f(data["ndvi_before"][row, col])
        ndvi_a = _safe_f(data["ndvi_after"][row, col])
        ndwi_b = _safe_f(data["ndwi_before"][row, col])
        ndwi_a = _safe_f(data["ndwi_after"][row, col])
        ndbi_b = _safe_f(data["ndbi_before"][row, col])
        ndbi_a = _safe_f(data["ndbi_after"][row, col])

    ndvi_diff = round(ndvi_a - ndvi_b, 4) if (ndvi_a is not None and ndvi_b is not None) else None
    ndwi_diff = round(ndwi_a - ndwi_b, 4) if (ndwi_a is not None and ndwi_b is not None) else None
    ndbi_diff = round(ndbi_a - ndbi_b, 4) if (ndbi_a is not None and ndbi_b is not None) else None

    evidence, explanation = assess_pixel_evidence(
        before_cls=before_cls,
        after_cls=after_cls,
        valid=is_valid,
        uncertain=is_uncertain,
        ndvi_diff=ndvi_diff,
        ndwi_diff=ndwi_diff,
        ndbi_diff=ndbi_diff,
        top_prob_before=tp_b,
        top_prob_after=tp_a,
    )

    b_name = DW_CLASSES.get(before_cls, "unknown")
    a_name = DW_CLASSES.get(after_cls, "unknown")
    transformation = "unchanged" if before_cls == after_cls else f"{b_name}_to_{a_name}"

    return {
        "analysis_id": analysis_id,
        "mode": results["mode"],
        "latitude": lat,
        "longitude": lon,
        "row": row,
        "col": col,
        "valid": is_valid,
        "changed": is_changed,
        "uncertain": is_uncertain,
        "before_class": b_name,
        "after_class": a_name,
        "transformation_category": transformation,
        "class_probabilities": {"before_top_prob": tp_b, "after_top_prob": tp_a},
        "observation_counts": {"before_dw_obs": obs_b, "after_dw_obs": obs_a},
        "spectral_indices": {
            "ndvi_before": ndvi_b,
            "ndvi_after": ndvi_a,
            "ndvi_difference": ndvi_diff,
            "ndwi_before": ndwi_b,
            "ndwi_after": ndwi_a,
            "ndbi_before": ndbi_b,
            "ndbi_after": ndbi_a,
        },
        "evidence_assessment": evidence,
        "explanation": explanation,
        "data_quality": "sufficient" if (is_valid and not is_uncertain) else "limited",
    }


def analyze_boundary_intersection(analysis_id: str, name: str, geometry: dict[str, Any]) -> dict[str, Any]:
    """Compute intersection between a user GeoJSON polygon and detected transformations."""
    analysis_dir = DATA_DIR / analysis_id
    grid_meta = json.loads((analysis_dir / "grid.json").read_text(encoding="utf-8"))
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    bounds = grid_meta["bounds"]
    size = int(grid_meta["grid_size"])
    px_area = float(grid_meta["pixel_area_km2"])

    poly_mask = _polygon_mask(geometry, bounds, size)
    with np.load(analysis_dir / "pixels.npz") as data:
        before = data["before"]
        after = data["after"]
        valid = data["valid"].astype(bool)
        changed = data["changed"].astype(bool)

    overlap = poly_mask & valid
    overlap_changed = overlap & changed
    veg_loss = overlap & np.isin(before, [1, 2, 3, 5]) & ~np.isin(after, [1, 2, 3, 5])
    urban_exp = overlap & (before != 6) & (after == 6)
    water_loss = overlap & (before == 0) & (after != 0)

    return {
        "analysis_id": analysis_id,
        "boundary_name": name,
        "mode": results["mode"],
        "overlap_area_km2": round(int(overlap.sum()) * px_area, 4),
        "changed_area_km2": round(int(overlap_changed.sum()) * px_area, 4),
        "vegetation_loss_km2": round(int(veg_loss.sum()) * px_area, 4),
        "urban_expansion_km2": round(int(urban_exp.sum()) * px_area, 4),
        "water_loss_km2": round(int(water_loss.sum()) * px_area, 4),
        "interpretation": (
            "Results represent potential boundary changes requiring field verification. "
            "Satellite imagery alone cannot confirm whether construction is illegal."
        ),
    }


def export_metrics_csv(analysis_id: str) -> str:
    results = json.loads((DATA_DIR / analysis_id / "results.json").read_text(encoding="utf-8"))
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["metric", "value", "analysis_id", "mode", "location", "start_year", "end_year"])
    for k, v in results["metrics"].items():
        writer.writerow([k, v, analysis_id, results["mode"], results["location"], results["start_year"], results["end_year"]])
    return buf.getvalue()


def generate_local_chat_reply(analysis_id: str, message: str) -> dict[str, Any]:
    """Compatibility wrapper calling ai_service.answer_question."""
    from services.ai_service import answer_question

    return answer_question(analysis_id, message)


def list_analysis_history() -> list[dict[str, Any]]:
    """List saved analyses on disk, newest first."""
    items: list[dict[str, Any]] = []
    if not DATA_DIR.exists():
        return items
    for child in DATA_DIR.iterdir():
        if not child.is_dir() or child.name in {"cache", "diagnostics", "reference_labels", "reports"}:
            continue
        status_file = child / "status.json"
        if not status_file.exists():
            continue
        try:
            st = read_status(child)
            req_file = child / "request.json"
            req_data = json.loads(req_file.read_text(encoding="utf-8")) if req_file.exists() else {}
            res_file = child / "results.json"
            res_data = json.loads(res_file.read_text(encoding="utf-8")) if res_file.exists() else {}
            items.append({
                "analysis_id": child.name,
                "status": st.get("status"),
                "mode": st.get("mode"),
                "location": req_data.get("location") or res_data.get("location"),
                "start_year": req_data.get("start_year") or res_data.get("start_year"),
                "end_year": req_data.get("end_year") or res_data.get("end_year"),
                "changed_area_km2": res_data.get("changed_area_km2"),
                "generated_at": res_data.get("generated_at"),
            })
        except Exception:
            continue
    items.sort(key=lambda x: x.get("generated_at") or "", reverse=True)
    return items
