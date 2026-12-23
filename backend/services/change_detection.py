"""9-class Dynamic World change detection, 9x9 matrix, filtering, and overlay rendering."""

from __future__ import annotations

from typing import Any

import numpy as np
from PIL import Image

from config import (
    AGRICULTURE_CLASS_IDS,
    BARE_CLASS_IDS,
    DW_CLASSES,
    DW_CLASS_NAMES,
    OVERLAY_HEX_COLORS,
    TREE_CLASS_IDS,
    URBAN_CLASS_IDS,
    VEGETATION_CLASS_IDS,
    WATER_CLASS_IDS,
)

# RGB palette for Dynamic World 9-class preview images
DW_CLASS_COLORS: dict[int, tuple[int, int, int]] = {
    0: (65, 155, 223),   # water
    1: (57, 125, 73),    # trees
    2: (136, 176, 83),   # grass
    3: (122, 135, 198),  # flooded_vegetation
    4: (228, 150, 53),   # crops
    5: (223, 195, 90),   # shrub_and_scrub
    6: (196, 40, 27),    # built
    7: (165, 155, 143),  # bare
    8: (240, 245, 250),  # snow_and_ice
}


def hex_to_rgba(hex_color: str, alpha: int = 180) -> tuple[int, int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def _in_classes(arr: np.ndarray, class_ids: tuple[int, ...]) -> np.ndarray:
    mask = np.zeros(arr.shape, dtype=bool)
    for cid in class_ids:
        mask |= arr == cid
    return mask


def apply_spatial_noise_filter(mask: np.ndarray, min_neighbors: int = 2) -> np.ndarray:
    """Remove isolated single-pixel speckles while preserving coherent patches."""
    if mask.shape[0] < 3 or mask.shape[1] < 3:
        return mask.copy()
    padded = np.pad(mask.astype(np.uint8), 1, mode="constant", constant_values=0)
    neighbors = (
        padded[:-2, :-2] + padded[:-2, 1:-1] + padded[:-2, 2:]
        + padded[1:-1, :-2] + padded[1:-1, 2:]
        + padded[2:, :-2] + padded[2:, 1:-1] + padded[2:, 2:]
    )
    return mask & (neighbors >= min_neighbors)


def assess_pixel_evidence(
    before_cls: int,
    after_cls: int,
    valid: bool,
    uncertain: bool,
    ndvi_diff: float | None,
    ndwi_diff: float | None,
    ndbi_diff: float | None,
    top_prob_before: float | None = None,
    top_prob_after: float | None = None,
) -> tuple[str, str]:
    """Classify supporting spectral evidence using explicit deterministic rules."""
    if not valid or uncertain:
        return (
            "insufficient_information",
            "Observation is masked, has low observation count, or falls below the probability threshold.",
        )

    b_name = DW_CLASSES.get(before_cls, "unknown")
    a_name = DW_CLASSES.get(after_cls, "unknown")
    if before_cls == after_cls:
        return (
            "supported",
            f"The selected location remained classified as {b_name} in both periods. Field verification is optional.",
        )

    signals = 0
    conflicts = 0
    notes: list[str] = []

    if before_cls in VEGETATION_CLASS_IDS and after_cls in URBAN_CLASS_IDS:
        if ndvi_diff is not None:
            if ndvi_diff < -0.05:
                signals += 1
                notes.append(f"vegetation signal decreased (NDVI {ndvi_diff:+.3f})")
            elif ndvi_diff > 0.05:
                conflicts += 1
                notes.append(f"NDVI increased ({ndvi_diff:+.3f}) despite built-up class transition")
        if ndbi_diff is not None and ndbi_diff > 0.03:
            signals += 1
            notes.append(f"built-up index increased (NDBI {ndbi_diff:+.3f})")
    elif before_cls in WATER_CLASS_IDS and after_cls not in WATER_CLASS_IDS:
        if ndwi_diff is not None:
            if ndwi_diff < -0.05:
                signals += 1
                notes.append(f"water signal decreased (NDWI {ndwi_diff:+.3f})")
            elif ndwi_diff > 0.05:
                conflicts += 1
                notes.append(f"NDWI increased ({ndwi_diff:+.3f}) despite water loss class")
    elif before_cls not in WATER_CLASS_IDS and after_cls in WATER_CLASS_IDS:
        if ndwi_diff is not None and ndwi_diff > 0.05:
            signals += 1
            notes.append(f"water signal increased (NDWI {ndwi_diff:+.3f})")
    elif after_cls in VEGETATION_CLASS_IDS and before_cls not in VEGETATION_CLASS_IDS:
        if ndvi_diff is not None and ndvi_diff > 0.05:
            signals += 1
            notes.append(f"vegetation signal increased (NDVI {ndvi_diff:+.3f})")

    if conflicts > 0:
        status = "conflicting"
    elif signals > 0:
        status = "supported"
    else:
        status = "needs_review"

    detail = f" ({'; '.join(notes)})" if notes else ""
    explanation = (
        f"The selected location was classified as {b_name} during the earlier period and "
        f"{a_name} during the recent period{detail}. Field verification is recommended."
    )
    if (top_prob_before is not None and top_prob_before < 0.6) or (
        top_prob_after is not None and top_prob_after < 0.6
    ):
        if status == "supported":
            status = "needs_review"
    return status, explanation


def compute_full_change_analysis(
    before: np.ndarray,
    after: np.ndarray,
    valid_mask: np.ndarray,
    uncertain_mask: np.ndarray,
    pixel_area_km2: float,
    apply_noise_filter: bool = True,
    selection_mask: np.ndarray | None = None,
) -> dict[str, Any]:
    """Compute 9x9 matrix, deduplicated unique changes, area metrics, and category masks."""
    selected = (
        selection_mask.astype(bool)
        if selection_mask is not None
        else np.ones(before.shape, dtype=bool)
    )
    valid = valid_mask.astype(bool) & selected
    uncertain = valid & uncertain_mask.astype(bool)
    confident_valid = valid & ~uncertain

    b_veg = _in_classes(before, VEGETATION_CLASS_IDS)
    a_veg = _in_classes(after, VEGETATION_CLASS_IDS)
    b_tree = _in_classes(before, TREE_CLASS_IDS)
    a_tree = _in_classes(after, TREE_CLASS_IDS)
    b_urban = _in_classes(before, URBAN_CLASS_IDS)
    a_urban = _in_classes(after, URBAN_CLASS_IDS)
    b_agri = _in_classes(before, AGRICULTURE_CLASS_IDS)
    a_agri = _in_classes(after, AGRICULTURE_CLASS_IDS)
    b_water = _in_classes(before, WATER_CLASS_IDS)
    a_water = _in_classes(after, WATER_CLASS_IDS)
    b_bare = _in_classes(before, BARE_CLASS_IDS)
    a_bare = _in_classes(after, BARE_CLASS_IDS)

    raw_masks = {
        "tree_loss": confident_valid & b_tree & ~a_tree,
        "tree_gain": confident_valid & ~b_tree & a_tree,
        "vegetation_loss": confident_valid & b_veg & ~a_veg,
        "vegetation_gain": confident_valid & ~b_veg & a_veg,
        "urban_expansion": confident_valid & ~b_urban & a_urban,
        "agricultural_loss": confident_valid & b_agri & ~a_agri,
        "agricultural_gain": confident_valid & ~b_agri & a_agri,
        "water_loss": confident_valid & b_water & ~a_water,
        "water_gain": confident_valid & ~b_water & a_water,
        "bare_change": confident_valid & (b_bare ^ a_bare),
    }

    if apply_noise_filter:
        masks = {k: apply_spatial_noise_filter(v, min_neighbors=1) for k, v in raw_masks.items()}
    else:
        masks = {k: v.copy() for k, v in raw_masks.items()}

    # Alias for Mission 01 compatibility
    masks["bare_ground_changes"] = masks["bare_change"]

    # Unique changed pixels (never double counted across overlapping categories)
    raw_changed = confident_valid & (before != after)
    changed_union = np.zeros(before.shape, dtype=bool)
    for key in (
        "tree_loss",
        "tree_gain",
        "vegetation_loss",
        "vegetation_gain",
        "urban_expansion",
        "agricultural_loss",
        "agricultural_gain",
        "water_loss",
        "water_gain",
        "bare_change",
    ):
        changed_union |= masks[key]
    masks["changed"] = changed_union
    masks["uncertain"] = uncertain

    total_pixels = int(selected.sum())
    valid_pixels = int(valid.sum())
    excluded_pixels = total_pixels - valid_pixels
    uncertain_pixels = int(uncertain.sum())
    changed_pixels = int(changed_union.sum())
    unchanged_pixels = int((valid & ~changed_union).sum())

    total_area_km2 = total_pixels * pixel_area_km2
    valid_area_km2 = valid_pixels * pixel_area_km2
    excluded_area_km2 = excluded_pixels * pixel_area_km2
    uncertain_area_km2 = uncertain_pixels * pixel_area_km2
    changed_area_km2 = changed_pixels * pixel_area_km2
    unchanged_area_km2 = unchanged_pixels * pixel_area_km2

    def _area_obj(px_count: int) -> dict[str, float]:
        km2 = px_count * pixel_area_km2
        return {
            "pixels": int(px_count),
            "area_m2": round(km2 * 1_000_000.0, 2),
            "area_ha": round(km2 * 100.0, 4),
            "area_km2": round(km2, 4),
        }

    # 9x9 transition matrix
    matrix_km2: dict[str, dict[str, float]] = {}
    matrix_ha: dict[str, dict[str, float]] = {}
    matrix_pixels: dict[str, dict[str, int]] = {}
    matrix_pct: dict[str, dict[str, float]] = {}
    matrix_sum_px = 0
    for src_id, src_name in DW_CLASSES.items():
        row_km2: dict[str, float] = {}
        row_ha: dict[str, float] = {}
        row_px: dict[str, int] = {}
        row_pct: dict[str, float] = {}
        for dst_id, dst_name in DW_CLASSES.items():
            cnt = int((valid & (before == src_id) & (after == dst_id)).sum())
            matrix_sum_px += cnt
            row_px[dst_name] = cnt
            row_km2[dst_name] = round(cnt * pixel_area_km2, 4)
            row_ha[dst_name] = round(cnt * pixel_area_km2 * 100.0, 4)
            row_pct[dst_name] = round((cnt / valid_pixels) * 100.0, 2) if valid_pixels else 0.0
        matrix_km2[src_name] = row_km2
        matrix_ha[src_name] = row_ha
        matrix_pixels[src_name] = row_px
        matrix_pct[src_name] = row_pct

    # Land-cover distributions (before & after) with net change and % change
    before_dist: dict[str, dict[str, Any]] = {}
    after_dist: dict[str, dict[str, Any]] = {}
    net_change: dict[str, dict[str, Any]] = {}
    for cid, cname in DW_CLASSES.items():
        b_cnt = int((valid & (before == cid)).sum())
        a_cnt = int((valid & (after == cid)).sum())
        b_km2 = b_cnt * pixel_area_km2
        a_km2 = a_cnt * pixel_area_km2
        pct_change = round(((a_km2 - b_km2) / b_km2) * 100.0, 2) if b_km2 > 0 else None
        before_dist[cname] = {
            "area_km2": round(b_km2, 4),
            "area_ha": round(b_km2 * 100.0, 4),
            "percentage": round((b_cnt / valid_pixels) * 100.0, 2) if valid_pixels else 0.0,
        }
        after_dist[cname] = {
            "area_km2": round(a_km2, 4),
            "area_ha": round(a_km2 * 100.0, 4),
            "percentage": round((a_cnt / valid_pixels) * 100.0, 2) if valid_pixels else 0.0,
        }
        net_change[cname] = {
            "delta_km2": round(a_km2 - b_km2, 4),
            "delta_ha": round((a_km2 - b_km2) * 100.0, 4),
            "percent_change": pct_change,
            "note": None if pct_change is not None else "Historical area is zero; percentage change is undefined.",
        }

    # Named specific transitions
    specific_transitions = {
        "trees_to_built": round(int((confident_valid & (before == 1) & (after == 6)).sum()) * pixel_area_km2, 4),
        "trees_to_bare": round(int((confident_valid & (before == 1) & (after == 7)).sum()) * pixel_area_km2, 4),
        "crops_to_built": round(int((confident_valid & (before == 4) & (after == 6)).sum()) * pixel_area_km2, 4),
        "water_to_bare": round(int((confident_valid & (before == 0) & (after == 7)).sum()) * pixel_area_km2, 4),
        "water_to_built": round(int((confident_valid & (before == 0) & (after == 6)).sum()) * pixel_area_km2, 4),
        "bare_to_vegetation": round(int((confident_valid & (before == 7) & a_veg).sum()) * pixel_area_km2, 4),
        "bare_to_built": round(int((confident_valid & (before == 7) & (after == 6)).sum()) * pixel_area_km2, 4),
        "built_to_vegetation": round(int((confident_valid & (before == 6) & a_veg).sum()) * pixel_area_km2, 4),
        "vegetation_to_crops": round(int((confident_valid & b_veg & (after == 4)).sum()) * pixel_area_km2, 4),
        "crops_to_vegetation": round(int((confident_valid & (before == 4) & a_veg).sum()) * pixel_area_km2, 4),
    }

    # Area invariants check
    invariants = {
        "valid_plus_excluded_equals_total": abs((valid_area_km2 + excluded_area_km2) - total_area_km2) < 1e-4,
        "changed_plus_unchanged_equals_valid": abs((changed_area_km2 + unchanged_area_km2) - valid_area_km2) < 1e-4,
        "matrix_total_equals_valid": matrix_sum_px == valid_pixels,
        "raw_changed_pixels": int(raw_changed.sum()),
        "filtered_changed_pixels": changed_pixels,
        "noise_filter_applied": apply_noise_filter,
    }

    metrics = {
        "total_area_km2": round(total_area_km2, 4),
        "total_area_ha": round(total_area_km2 * 100.0, 4),
        "total_area_m2": round(total_area_km2 * 1_000_000.0, 2),
        "valid_analyzed_area_km2": round(valid_area_km2, 4),
        "valid_area_km2": round(valid_area_km2, 4),
        "valid_area_ha": round(valid_area_km2 * 100.0, 4),
        "valid_area_m2": round(valid_area_km2 * 1_000_000.0, 2),
        "excluded_area_km2": round(excluded_area_km2, 4),
        "unchanged_area_km2": round(unchanged_area_km2, 4),
        "changed_area_km2": round(changed_area_km2, 4),
        "changed_area_ha": round(changed_area_km2 * 100.0, 4),
        "changed_area_m2": round(changed_area_km2 * 1_000_000.0, 2),
        "tree_loss_km2": round(int(masks["tree_loss"].sum()) * pixel_area_km2, 4),
        "tree_gain_km2": round(int(masks["tree_gain"].sum()) * pixel_area_km2, 4),
        "vegetation_loss_km2": round(int(masks["vegetation_loss"].sum()) * pixel_area_km2, 4),
        "vegetation_gain_km2": round(int(masks["vegetation_gain"].sum()) * pixel_area_km2, 4),
        "urban_expansion_km2": round(int(masks["urban_expansion"].sum()) * pixel_area_km2, 4),
        "agricultural_loss_km2": round(int(masks["agricultural_loss"].sum()) * pixel_area_km2, 4),
        "agricultural_gain_km2": round(int(masks["agricultural_gain"].sum()) * pixel_area_km2, 4),
        "water_loss_km2": round(int(masks["water_loss"].sum()) * pixel_area_km2, 4),
        "water_gain_km2": round(int(masks["water_gain"].sum()) * pixel_area_km2, 4),
        "bare_change_km2": round(int(masks["bare_change"].sum()) * pixel_area_km2, 4),
        "bare_ground_changes_km2": round(int(masks["bare_change"].sum()) * pixel_area_km2, 4),
        "uncertain_area_km2": round(uncertain_area_km2, 4),
        "valid_coverage_pct": round((valid_pixels / total_pixels) * 100.0, 2) if total_pixels else 0.0,
    }

    return {
        "masks": masks,
        "raw_masks": raw_masks,
        "metrics": metrics,
        "area_breakdown": {k: _area_obj(int(v.sum())) for k, v in masks.items()},
        "land_cover_distribution": {"before": before_dist, "after": after_dist},
        "net_change": net_change,
        "specific_transitions_km2": specific_transitions,
        "transformation_matrix": matrix_km2,
        "transition_matrix_ha": matrix_ha,
        "transition_matrix_pixels": matrix_pixels,
        "transition_matrix_pct": matrix_pct,
        "class_names": DW_CLASS_NAMES,
        "invariants": invariants,
    }


def render_class_map_png(cls_grid: np.ndarray, valid_mask: np.ndarray) -> Image.Image:
    h, w = cls_grid.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    for cid, color in DW_CLASS_COLORS.items():
        m = valid_mask & (cls_grid == cid)
        rgba[m, :3] = color
        rgba[m, 3] = 230
    return Image.fromarray(rgba, mode="RGBA")


def render_overlay_png(mask: np.ndarray, layer_key: str) -> Image.Image:
    hex_c = OVERLAY_HEX_COLORS.get(layer_key, "#EF4444")
    rgba_c = hex_to_rgba(hex_c, alpha=185 if layer_key != "uncertain" else 155)
    h, w = mask.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[mask] = rgba_c
    return Image.fromarray(rgba, mode="RGBA")
