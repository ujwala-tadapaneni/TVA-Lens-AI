"""Simulated satellite image processing and change-detection engine."""

from __future__ import annotations

import csv
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image, ImageDraw

from config import DATA_DIR, DATA_MODE, GRID_SIZE, LAYER_DESCRIPTIONS
from models import AnalyzeRequest

CLASS_NAMES = {
    0: "vegetation",
    1: "urban",
    2: "agriculture",
    3: "water",
    4: "bare_ground",
}

VEGETATION = 0
URBAN = 1
AGRICULTURE = 2
WATER = 3
BARE_GROUND = 4

CLASS_COLORS = {
    VEGETATION: (34, 120, 58),
    URBAN: (168, 170, 176),
    AGRICULTURE: (158, 184, 72),
    WATER: (28, 92, 168),
    BARE_GROUND: (184, 148, 102),
}

OVERLAY_COLORS = {
    "vegetation_loss": (220, 38, 38, 175),       # Red
    "vegetation_gain": (34, 197, 94, 175),       # Green
    "urban_expansion": (249, 115, 22, 175),      # Orange
    "agricultural_loss": (234, 179, 8, 175),     # Yellow
    "water_loss": (168, 85, 247, 175),           # Purple
    "water_gain": (6, 182, 212, 175),            # Cyan
    "bare_ground_changes": (161, 98, 7, 175),    # Brown/Amber
    "changed": (239, 68, 68, 165),               # Crimson
    "uncertain": (148, 163, 184, 150),           # Slate
}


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

    lat_deg = req.radius_km / 111.32
    cos_lat = max(math.cos(math.radians(req.latitude)), 1e-6)
    lon_deg = req.radius_km / (111.32 * cos_lat)
    return {
        "west": round(req.longitude - lon_deg, 6),
        "south": round(req.latitude - lat_deg, 6),
        "east": round(req.longitude + lon_deg, 6),
        "north": round(req.latitude + lat_deg, 6),
    }


def compute_change_statistics(
    before: np.ndarray,
    after: np.ndarray,
    valid_mask: np.ndarray,
    uncertain_mask: np.ndarray,
    pixel_area_km2: float,
) -> dict[str, Any]:
    """Calculate area statistics and transformation matrix from pixel arrays.

    Each changed pixel is counted at most once in total changed area even when
    multiple change categories overlap (e.g., vegetation_loss + urban_expansion).
    """
    valid = valid_mask.astype(bool)
    total_pixels = int(before.size)
    valid_pixels = int(valid.sum())

    veg_loss = valid & (before == VEGETATION) & (after != VEGETATION)
    veg_gain = valid & (before != VEGETATION) & (after == VEGETATION)
    urban_exp = valid & (before != URBAN) & (after == URBAN)
    agri_loss = valid & (before == AGRICULTURE) & (after != AGRICULTURE)
    water_loss = valid & (before == WATER) & (after != WATER)
    water_gain = valid & (before != WATER) & (after == WATER)
    bare_change = valid & (
        ((before == BARE_GROUND) & (after != BARE_GROUND))
        | ((before != BARE_GROUND) & (after == BARE_GROUND))
    )

    # Union of all change masks ensures overlapping categories are counted once.
    changed_union = (
        veg_loss
        | veg_gain
        | urban_exp
        | agri_loss
        | water_loss
        | water_gain
        | bare_change
    )

    total_area_km2 = round(total_pixels * pixel_area_km2, 4)
    valid_analyzed_area_km2 = round(valid_pixels * pixel_area_km2, 4)
    changed_area_km2 = round(int(changed_union.sum()) * pixel_area_km2, 4)
    valid_coverage_pct = round((valid_pixels / total_pixels) * 100.0, 2) if total_pixels else 0.0

    before_dist: dict[str, dict[str, float]] = {}
    after_dist: dict[str, dict[str, float]] = {}
    for cls_id, cls_name in CLASS_NAMES.items():
        b_cnt = int((valid & (before == cls_id)).sum())
        a_cnt = int((valid & (after == cls_id)).sum())
        before_dist[cls_name] = {
            "area_km2": round(b_cnt * pixel_area_km2, 4),
            "percentage": round((b_cnt / valid_pixels) * 100.0, 2) if valid_pixels else 0.0,
        }
        after_dist[cls_name] = {
            "area_km2": round(a_cnt * pixel_area_km2, 4),
            "percentage": round((a_cnt / valid_pixels) * 100.0, 2) if valid_pixels else 0.0,
        }

    transformation_matrix: dict[str, dict[str, float]] = {}
    for src_id, src_name in CLASS_NAMES.items():
        row_dict: dict[str, float] = {}
        for dst_id, dst_name in CLASS_NAMES.items():
            cnt = int((valid & (before == src_id) & (after == dst_id)).sum())
            row_dict[dst_name] = round(cnt * pixel_area_km2, 4)
        transformation_matrix[src_name] = row_dict

    return {
        "masks": {
            "vegetation_loss": veg_loss,
            "vegetation_gain": veg_gain,
            "urban_expansion": urban_exp,
            "agricultural_loss": agri_loss,
            "water_loss": water_loss,
            "water_gain": water_gain,
            "bare_ground_changes": bare_change,
            "changed": changed_union,
            "uncertain": valid & uncertain_mask.astype(bool),
        },
        "metrics": {
            "total_area_km2": total_area_km2,
            "valid_analyzed_area_km2": valid_analyzed_area_km2,
            "changed_area_km2": changed_area_km2,
            "vegetation_loss_km2": round(int(veg_loss.sum()) * pixel_area_km2, 4),
            "vegetation_gain_km2": round(int(veg_gain.sum()) * pixel_area_km2, 4),
            "urban_expansion_km2": round(int(urban_exp.sum()) * pixel_area_km2, 4),
            "agricultural_loss_km2": round(int(agri_loss.sum()) * pixel_area_km2, 4),
            "water_loss_km2": round(int(water_loss.sum()) * pixel_area_km2, 4),
            "water_gain_km2": round(int(water_gain.sum()) * pixel_area_km2, 4),
            "bare_ground_changes_km2": round(int(bare_change.sum()) * pixel_area_km2, 4),
            "uncertain_area_km2": round(int((valid & uncertain_mask).sum()) * pixel_area_km2, 4),
            "valid_coverage_pct": valid_coverage_pct,
        },
        "land_cover_distribution": {
            "before": before_dist,
            "after": after_dist,
        },
        "transformation_matrix": transformation_matrix,
    }


def _seed_from_request(req: AnalyzeRequest) -> int:
    key = f"{req.location}|{req.latitude:.4f}|{req.longitude:.4f}|{req.start_year}|{req.end_year}|{req.radius_km:.2f}"
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
    return int(digest[:8], 16)


def _build_valid_mask(req: AnalyzeRequest, bounds: dict[str, float], size: int, rng: np.random.Generator) -> np.ndarray:
    if req.geometry and req.geometry.get("coordinates"):
        ring = req.geometry["coordinates"][0]
        west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
        lon_span = max(east - west, 1e-9)
        lat_span = max(north - south, 1e-9)
        poly_px = [
            (
                (float(p[0]) - west) / lon_span * (size - 1),
                (north - float(p[1])) / lat_span * (size - 1),
            )
            for p in ring
        ]
        mask_img = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask_img).polygon(poly_px, fill=1)
        valid = np.array(mask_img, dtype=bool)
    else:
        yy, xx = np.ogrid[:size, :size]
        center = (size - 1) / 2.0
        radius_px = size * 0.48
        valid = ((xx - center) ** 2 + (yy - center) ** 2) <= (radius_px ** 2)

    # Simulate minor cloud/shadow occlusion (~3% of pixels)
    cloud_noise = rng.random((size, size))
    yy, xx = np.meshgrid(np.linspace(0, 1, size), np.linspace(0, 1, size), indexing="ij")
    cloud_patch = ((xx - 0.78) ** 2 + (yy - 0.22) ** 2) < 0.008
    valid = valid & ~cloud_patch & (cloud_noise > 0.015)
    return valid


def _generate_land_cover(req: AnalyzeRequest, size: int, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    yy, xx = np.meshgrid(np.linspace(0.0, 1.0, size), np.linspace(0.0, 1.0, size), indexing="ij")

    # Smooth spatial fields for realistic clusters
    field_a = np.sin(xx * 5.2 + rng.uniform(0, 2)) * np.cos(yy * 4.7 + rng.uniform(0, 2))
    field_b = np.sin((xx + yy) * 6.5) + 0.35 * rng.normal(0.0, 1.0, (size, size))

    before = np.full((size, size), VEGETATION, dtype=np.uint8)
    before[field_a < -0.25] = AGRICULTURE
    before[(xx > 0.62) & (yy > 0.55) & (field_b > -0.2)] = URBAN
    before[((xx - 0.24) ** 2 + (yy - 0.72) ** 2) < 0.028] = WATER
    before[(field_b > 0.95) & (before != WATER)] = BARE_GROUND

    after = before.copy()
    year_factor = min(1.0, max(0.15, (req.end_year - req.start_year) / 7.0))

    # Urban expansion around existing urban core and a secondary node
    urban_growth_zone = (((xx - 0.68) ** 2 + (yy - 0.58) ** 2) < (0.04 + 0.05 * year_factor)) | (
        ((xx - 0.35) ** 2 + (yy - 0.32) ** 2) < (0.015 + 0.025 * year_factor)
    )
    after[urban_growth_zone & ((before == VEGETATION) | (before == AGRICULTURE))] = URBAN

    # Vegetation loss to bare ground / agriculture
    veg_clear = ((xx - 0.5) ** 2 + (yy - 0.22) ** 2) < (0.018 * year_factor + 0.006)
    after[veg_clear & (before == VEGETATION)] = BARE_GROUND

    # Modest vegetation gain in northern/western riparian patch
    veg_regrow = ((xx - 0.18) ** 2 + (yy - 0.28) ** 2) < (0.012 * year_factor + 0.005)
    after[veg_regrow & (before == BARE_GROUND)] = VEGETATION
    after[veg_regrow & (before == AGRICULTURE)] = VEGETATION

    # Water shrinkage at lake edge and small seasonal water gain
    water_shrink = (((xx - 0.24) ** 2 + (yy - 0.72) ** 2) >= 0.017) & (before == WATER)
    after[water_shrink] = BARE_GROUND

    water_expand = (((xx - 0.20) ** 2 + (yy - 0.80) ** 2) < 0.004) & (before != WATER)
    after[water_expand] = WATER

    return before, after


def _render_satellite_rgb(cls_grid: np.ndarray, valid_mask: np.ndarray, rng: np.random.Generator) -> Image.Image:
    h, w = cls_grid.shape
    rgb = np.zeros((h, w, 3), dtype=np.uint8)
    for cls_id, color in CLASS_COLORS.items():
        mask = cls_grid == cls_id
        rgb[mask] = color

    # Add subtle natural texture noise
    texture = rng.integers(-14, 15, size=(h, w, 3), dtype=np.int16)
    rgb = np.clip(rgb.astype(np.int16) + texture, 0, 255).astype(np.uint8)
    # Darken/mask invalid pixels softly
    rgb[~valid_mask] = (24, 28, 36)
    return Image.fromarray(rgb, mode="RGB")


def _render_transparent_overlay(mask: np.ndarray, rgba_color: tuple[int, int, int, int]) -> Image.Image:
    h, w = mask.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[mask] = rgba_color
    return Image.fromarray(rgba, mode="RGBA")


def _compute_spectral_indices(cls_grid: np.ndarray, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    h, w = cls_grid.shape
    ndvi = np.zeros((h, w), dtype=np.float32)
    ndwi = np.zeros((h, w), dtype=np.float32)
    ndbi = np.zeros((h, w), dtype=np.float32)

    profiles = {
        VEGETATION: (0.72, -0.35, -0.28),
        URBAN: (0.12, -0.22, 0.34),
        AGRICULTURE: (0.48, -0.18, -0.08),
        WATER: (-0.28, 0.62, -0.40),
        BARE_GROUND: (0.14, -0.12, 0.18),
    }
    for cls_id, (v, wi, bi) in profiles.items():
        m = cls_grid == cls_id
        ndvi[m] = v
        ndwi[m] = wi
        ndbi[m] = bi

    ndvi = np.clip(ndvi + rng.normal(0.0, 0.03, (h, w)).astype(np.float32), -1.0, 1.0)
    ndwi = np.clip(ndwi + rng.normal(0.0, 0.03, (h, w)).astype(np.float32), -1.0, 1.0)
    ndbi = np.clip(ndbi + rng.normal(0.0, 0.03, (h, w)).astype(np.float32), -1.0, 1.0)
    return ndvi, ndwi, ndbi


def _compute_hotspots(
    masks: dict[str, np.ndarray],
    bounds: dict[str, float],
    pixel_area_km2: float,
    size: int,
) -> list[dict[str, Any]]:
    tile_div = 4
    step = size // tile_div
    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
    lon_step = (east - west) / tile_div
    lat_step = (north - south) / tile_div

    categories = [
        "urban_expansion",
        "vegetation_loss",
        "agricultural_loss",
        "water_loss",
        "water_gain",
        "vegetation_gain",
        "bare_ground_changes",
    ]

    candidates: list[dict[str, Any]] = []
    changed = masks["changed"]
    for r in range(tile_div):
        for c in range(tile_div):
            r0, r1 = r * step, (r + 1) * step
            c0, c1 = c * step, (c + 1) * step
            tile_changed = int(changed[r0:r1, c0:c1].sum())
            if tile_changed == 0:
                continue

            cat_counts = {cat: int(masks[cat][r0:r1, c0:c1].sum()) for cat in categories}
            dominant = max(cat_counts, key=lambda k: cat_counts[k])

            t_west = round(west + c * lon_step, 6)
            t_east = round(west + (c + 1) * lon_step, 6)
            t_north = round(north - r * lat_step, 6)
            t_south = round(north - (r + 1) * lat_step, 6)
            area = round(tile_changed * pixel_area_km2, 4)

            candidates.append({
                "center_lat": round((t_north + t_south) / 2.0, 6),
                "center_lon": round((t_west + t_east) / 2.0, 6),
                "bounds": {
                    "west": t_west,
                    "south": t_south,
                    "east": t_east,
                    "north": t_north,
                },
                "changed_area_km2": area,
                "changed_pixels": tile_changed,
                "dominant_change": dominant,
            })

    candidates.sort(key=lambda item: item["changed_area_km2"], reverse=True)
    hotspots: list[dict[str, Any]] = []
    for idx, item in enumerate(candidates[:5], start=1):
        severity = "high" if idx == 1 else ("medium" if idx <= 3 else "low")
        hotspots.append({
            "rank": idx,
            "hotspot_id": f"HS-{idx:02d}",
            "severity": severity,
            **item,
        })
    return hotspots


def write_status(analysis_dir: Path, payload: dict[str, Any]) -> None:
    analysis_dir.mkdir(parents=True, exist_ok=True)
    (analysis_dir / "status.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")


def run_simulated_analysis(analysis_id: str, req: AnalyzeRequest) -> None:
    """Execute simulated satellite analysis and persist all artifacts to disk."""
    analysis_dir = DATA_DIR / analysis_id
    analysis_dir.mkdir(parents=True, exist_ok=True)

    try:
        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "initializing_grid",
            "progress": 10,
            "mode": DATA_MODE,
        })

        rng = np.random.default_rng(_seed_from_request(req))
        bounds = compute_bounds(req)
        size = GRID_SIZE

        # Approximate bbox area in km^2
        mean_lat = (bounds["south"] + bounds["north"]) / 2.0
        height_km = (bounds["north"] - bounds["south"]) * 111.32
        width_km = (bounds["east"] - bounds["west"]) * 111.32 * max(math.cos(math.radians(mean_lat)), 1e-6)
        bbox_area_km2 = max(height_km * width_km, 1e-4)
        pixel_area_km2 = bbox_area_km2 / float(size * size)

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "generating_synthetic_imagery",
            "progress": 35,
            "mode": DATA_MODE,
        })

        valid_mask = _build_valid_mask(req, bounds, size, rng)
        before_cls, after_cls = _generate_land_cover(req, size, rng)
        uncertain_mask = valid_mask & (rng.random((size, size)) < 0.035)

        before_img = _render_satellite_rgb(before_cls, valid_mask, rng)
        after_img = _render_satellite_rgb(after_cls, valid_mask, rng)
        before_img.save(analysis_dir / "before.png", format="PNG")
        after_img.save(analysis_dir / "after.png", format="PNG")

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "computing_change_statistics",
            "progress": 65,
            "mode": DATA_MODE,
        })

        stats = compute_change_statistics(
            before=before_cls,
            after=after_cls,
            valid_mask=valid_mask,
            uncertain_mask=uncertain_mask,
            pixel_area_km2=pixel_area_km2,
        )
        masks = stats["masks"]
        metrics = stats["metrics"]

        for layer_key, rgba in OVERLAY_COLORS.items():
            filename = LAYER_DESCRIPTIONS[layer_key][0]
            overlay_img = _render_transparent_overlay(masks[layer_key], rgba)
            overlay_img.save(analysis_dir / filename, format="PNG")

        ndvi_b, ndwi_b, ndbi_b = _compute_spectral_indices(before_cls, rng)
        ndvi_a, ndwi_a, ndbi_a = _compute_spectral_indices(after_cls, rng)

        np.savez_compressed(
            analysis_dir / "pixels.npz",
            before=before_cls,
            after=after_cls,
            valid=valid_mask,
            changed=masks["changed"],
            uncertain=masks["uncertain"],
            ndvi_before=ndvi_b,
            ndvi_after=ndvi_a,
            ndwi_before=ndwi_b,
            ndwi_after=ndwi_a,
            ndbi_before=ndbi_b,
            ndbi_after=ndbi_a,
        )

        # Save label mapping CSV
        with (analysis_dir / "labels.csv").open("w", newline="", encoding="utf-8") as fh:
            writer = csv.writer(fh)
            writer.writerow(["class_id", "class_name"])
            for cid, cname in CLASS_NAMES.items():
                writer.writerow([cid, cname])

        # Save grid metadata
        grid_meta = {
            "analysis_id": analysis_id,
            "grid_size": size,
            "pixel_area_km2": round(pixel_area_km2, 8),
            "bounds": bounds,
        }
        (analysis_dir / "grid.json").write_text(json.dumps(grid_meta, indent=2), encoding="utf-8")

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "detecting_hotspots",
            "progress": 85,
            "mode": DATA_MODE,
        })

        hotspots = _compute_hotspots(masks, bounds, pixel_area_km2, size)
        hotspots_payload = {
            "analysis_id": analysis_id,
            "mode": DATA_MODE,
            "hotspots": hotspots,
        }
        (analysis_dir / "hotspots.json").write_text(json.dumps(hotspots_payload, indent=2), encoding="utf-8")

        layers_payload = {
            "analysis_id": analysis_id,
            "mode": DATA_MODE,
            "bounds": bounds,
            "bbox": [bounds["west"], bounds["south"], bounds["east"], bounds["north"]],
            "layers": {
                key: {
                    "label": desc,
                    "filename": fname,
                    "url": f"/outputs/{analysis_id}/{fname}",
                }
                for key, (fname, desc) in LAYER_DESCRIPTIONS.items()
            },
        }
        (analysis_dir / "layers.json").write_text(json.dumps(layers_payload, indent=2), encoding="utf-8")

        summary = (
            f"Simulated analysis for {req.location} ({req.start_year}-{req.end_year}) "
            f"detected {metrics['changed_area_km2']:.4f} km^2 of total land transformation "
            f"across {metrics['valid_analyzed_area_km2']:.4f} km^2 of valid analyzed area. "
            f"Primary drivers include {metrics['urban_expansion_km2']:.4f} km^2 of urban expansion "
            f"and {metrics['vegetation_loss_km2']:.4f} km^2 of vegetation loss."
        )

        results_payload = {
            "analysis_id": analysis_id,
            "location": req.location,
            "latitude": req.latitude,
            "longitude": req.longitude,
            "start_year": req.start_year,
            "end_year": req.end_year,
            "radius_km": req.radius_km,
            "mode": DATA_MODE,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "metrics": metrics,
            "land_cover_distribution": stats["land_cover_distribution"],
            "transformation_matrix": stats["transformation_matrix"],
            "summary": summary,
            "dataset_limitations": [
                "Simulated mode uses synthetic pixel grids rather than live satellite scenes.",
                "Do not interpret simulated outputs as real-world geographical evidence.",
                "Cloud/shadow exclusion and uncertainty masks are synthetically generated.",
            ],
        }
        (analysis_dir / "results.json").write_text(json.dumps(results_payload, indent=2), encoding="utf-8")

        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "completed",
            "stage": "completed",
            "progress": 100,
            "mode": DATA_MODE,
        })
    except Exception as exc:
        write_status(analysis_dir, {
            "analysis_id": analysis_id,
            "status": "failed",
            "stage": "error",
            "progress": 100,
            "mode": DATA_MODE,
            "error": str(exc),
        })


def inspect_pixel(analysis_id: str, lat: float, lon: float) -> dict[str, Any]:
    """Return pixel-level land cover and spectral indices for (lat, lon)."""
    analysis_dir = DATA_DIR / analysis_id
    grid_meta = json.loads((analysis_dir / "grid.json").read_text(encoding="utf-8"))
    bounds = grid_meta["bounds"]
    size = int(grid_meta["grid_size"])

    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]
    if not (west <= lon <= east and south <= lat <= north):
        raise ValueError(
            f"Coordinates ({lat}, {lon}) are outside analysis bounds "
            f"[{west}, {south}, {east}, {north}]"
        )

    col = min(size - 1, max(0, int((lon - west) / max(east - west, 1e-9) * size)))
    row = min(size - 1, max(0, int((north - lat) / max(north - south, 1e-9) * size)))

    with np.load(analysis_dir / "pixels.npz") as data:
        before_cls = int(data["before"][row, col])
        after_cls = int(data["after"][row, col])
        is_valid = bool(data["valid"][row, col])
        is_changed = bool(data["changed"][row, col])
        is_uncertain = bool(data["uncertain"][row, col])
        ndvi_b = round(float(data["ndvi_before"][row, col]), 4)
        ndvi_a = round(float(data["ndvi_after"][row, col]), 4)
        ndwi_b = round(float(data["ndwi_before"][row, col]), 4)
        ndwi_a = round(float(data["ndwi_after"][row, col]), 4)
        ndbi_b = round(float(data["ndbi_before"][row, col]), 4)
        ndbi_a = round(float(data["ndbi_after"][row, col]), 4)

    return {
        "analysis_id": analysis_id,
        "mode": DATA_MODE,
        "latitude": lat,
        "longitude": lon,
        "row": row,
        "col": col,
        "valid": is_valid,
        "changed": is_changed,
        "uncertain": is_uncertain,
        "before_class": CLASS_NAMES.get(before_cls, "unknown"),
        "after_class": CLASS_NAMES.get(after_cls, "unknown"),
        "spectral_indices": {
            "ndvi_before": ndvi_b,
            "ndvi_after": ndvi_a,
            "ndwi_before": ndwi_b,
            "ndwi_after": ndwi_a,
            "ndbi_before": ndbi_b,
            "ndbi_after": ndbi_a,
        },
    }


def generate_local_chat_reply(analysis_id: str, message: str) -> dict[str, Any]:
    """Answer user questions deterministically from saved analysis statistics."""
    analysis_dir = DATA_DIR / analysis_id
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    hotspots_data = json.loads((analysis_dir / "hotspots.json").read_text(encoding="utf-8"))
    m = results["metrics"]
    q = message.lower()

    if "vegetation" in q or "forest" in q or "green" in q or "tree" in q:
        answer = (
            f"In {results['location']} ({results['start_year']}-{results['end_year']}), "
            f"vegetation loss was {m['vegetation_loss_km2']:.4f} km^2 and "
            f"vegetation gain was {m['vegetation_gain_km2']:.4f} km^2 "
            f"(simulated mode)."
        )
    elif "urban" in q or "city" in q or "built" in q or "building" in q:
        answer = (
            f"Urban expansion in {results['location']} ({results['start_year']}-{results['end_year']}) "
            f"covered {m['urban_expansion_km2']:.4f} km^2 out of {m['changed_area_km2']:.4f} km^2 "
            f"of total changed area (simulated mode)."
        )
    elif "water" in q or "lake" in q or "river" in q:
        answer = (
            f"Water loss was {m['water_loss_km2']:.4f} km^2 and water gain was "
            f"{m['water_gain_km2']:.4f} km^2 in {results['location']} (simulated mode)."
        )
    elif "agri" in q or "farm" in q or "crop" in q:
        answer = (
            f"Agricultural loss in {results['location']} ({results['start_year']}-{results['end_year']}) "
            f"was {m['agricultural_loss_km2']:.4f} km^2 (simulated mode)."
        )
    elif "hotspot" in q or "where" in q or "cluster" in q:
        hs = hotspots_data.get("hotspots", [])
        if hs:
            top = hs[0]
            answer = (
                f"Top change hotspot {top['hotspot_id']} is centered at "
                f"({top['center_lat']}, {top['center_lon']}) with {top['changed_area_km2']:.4f} km^2 "
                f"changed, driven primarily by {top['dominant_change']} (simulated mode)."
            )
        else:
            answer = "No significant change hotspots were detected in this analysis."
    else:
        answer = results["summary"]

    return {
        "analysis_id": analysis_id,
        "mode": DATA_MODE,
        "answer": answer,
        "referenced_metrics": {
            "total_area_km2": m["total_area_km2"],
            "valid_analyzed_area_km2": m["valid_analyzed_area_km2"],
            "changed_area_km2": m["changed_area_km2"],
            "vegetation_loss_km2": m["vegetation_loss_km2"],
            "urban_expansion_km2": m["urban_expansion_km2"],
        },
    }

