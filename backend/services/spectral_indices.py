"""Vectorized spectral index computation and visualization service."""

from __future__ import annotations

from typing import Any

import numpy as np
from PIL import Image


def _safe_norm_diff(a: np.ndarray, b: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    a_f = a.astype(np.float32)
    b_f = b.astype(np.float32)
    denom = a_f + b_f
    out = np.full(a_f.shape, np.nan, dtype=np.float32)
    good = valid_mask & np.isfinite(a_f) & np.isfinite(b_f) & (np.abs(denom) > 1e-6)
    out[good] = np.clip((a_f[good] - b_f[good]) / denom[good], -1.0, 1.0)
    return out


def compute_ndvi(b8_nir: np.ndarray, b4_red: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """NDVI = (B8 - B4) / (B8 + B4)."""
    return _safe_norm_diff(b8_nir, b4_red, valid_mask)


def compute_ndwi(b3_green: np.ndarray, b8_nir: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """NDWI = (B3 - B8) / (B3 + B8)."""
    return _safe_norm_diff(b3_green, b8_nir, valid_mask)


def compute_ndbi(b11_swir: np.ndarray, b8_nir: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """NDBI = (B11 - B8) / (B11 + B8)."""
    return _safe_norm_diff(b11_swir, b8_nir, valid_mask)


def compute_mndwi(b3_green: np.ndarray, b11_swir: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """MNDWI = (B3 - B11) / (B3 + B11)."""
    return _safe_norm_diff(b3_green, b11_swir, valid_mask)


def compute_bsi(
    b2_blue: np.ndarray,
    b4_red: np.ndarray,
    b8_nir: np.ndarray,
    b11_swir: np.ndarray,
    valid_mask: np.ndarray,
) -> np.ndarray:
    """Bare Soil Index = ((B11 + B4) - (B8 + B2)) / ((B11 + B4) + (B8 + B2))."""
    num = (b11_swir.astype(np.float32) + b4_red.astype(np.float32)) - (
        b8_nir.astype(np.float32) + b2_blue.astype(np.float32)
    )
    den = (b11_swir.astype(np.float32) + b4_red.astype(np.float32)) + (
        b8_nir.astype(np.float32) + b2_blue.astype(np.float32)
    )
    out = np.full(num.shape, np.nan, dtype=np.float32)
    good = valid_mask & np.isfinite(num) & np.isfinite(den) & (np.abs(den) > 1e-6)
    out[good] = np.clip(num[good] / den[good], -1.0, 1.0)
    return out


def summarize_index(arr: np.ndarray, valid_mask: np.ndarray, bins: int = 10) -> dict[str, Any]:
    """Return summary stats and histogram for a spectral index array."""
    vals = arr[valid_mask & np.isfinite(arr)]
    if vals.size == 0:
        return {
            "mean": None,
            "min": None,
            "max": None,
            "std": None,
            "valid_count": 0,
            "histogram": {"counts": [], "edges": []},
        }
    counts, edges = np.histogram(vals, bins=bins, range=(-1.0, 1.0))
    return {
        "mean": round(float(np.mean(vals)), 4),
        "min": round(float(np.min(vals)), 4),
        "max": round(float(np.max(vals)), 4),
        "std": round(float(np.std(vals)), 4),
        "valid_count": int(vals.size),
        "histogram": {
            "counts": [int(c) for c in counts],
            "edges": [round(float(e), 3) for e in edges],
        },
    }


def _interp_palette(t: np.ndarray, stops: list[tuple[float, tuple[int, int, int]]]) -> np.ndarray:
    h, w = t.shape
    rgb = np.zeros((h, w, 3), dtype=np.uint8)
    for i in range(len(stops) - 1):
        p0, c0 = stops[i]
        p1, c1 = stops[i + 1]
        m = (t >= p0) & (t <= p1)
        if not m.any():
            continue
        frac = ((t[m] - p0) / max(p1 - p0, 1e-6))[..., None]
        c0_arr = np.array(c0, dtype=np.float32)
        c1_arr = np.array(c1, dtype=np.float32)
        rgb[m] = np.clip(c0_arr + frac * (c1_arr - c0_arr), 0, 255).astype(np.uint8)
    return rgb


def render_index_png(arr: np.ndarray, valid_mask: np.ndarray, kind: str = "ndvi") -> Image.Image:
    """Render a spectral index array as an RGBA georeferenceable PNG."""
    h, w = arr.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    good = valid_mask & np.isfinite(arr)
    if not good.any():
        return Image.fromarray(rgba, mode="RGBA")

    if kind == "ndvi":
        t = np.clip((np.nan_to_num(arr, nan=0.0) + 0.2) / 1.0, 0.0, 1.0)
        stops = [
            (0.0, (120, 72, 42)),
            (0.35, (234, 214, 130)),
            (0.65, (74, 184, 86)),
            (1.0, (12, 96, 44)),
        ]
    elif kind == "ndvi_diff":
        t = np.clip((np.nan_to_num(arr, nan=0.0) + 0.6) / 1.2, 0.0, 1.0)
        stops = [
            (0.0, (220, 38, 38)),
            (0.5, (241, 245, 249)),
            (1.0, (22, 163, 74)),
        ]
    elif kind == "ndwi":
        t = np.clip((np.nan_to_num(arr, nan=0.0) + 0.5) / 1.0, 0.0, 1.0)
        stops = [
            (0.0, (180, 138, 92)),
            (0.5, (226, 232, 240)),
            (1.0, (14, 116, 204)),
        ]
    else:  # ndbi
        t = np.clip((np.nan_to_num(arr, nan=0.0) + 0.5) / 1.0, 0.0, 1.0)
        stops = [
            (0.0, (22, 163, 74)),
            (0.5, (241, 245, 249)),
            (1.0, (249, 115, 22)),
        ]

    rgb = _interp_palette(t, stops)
    rgba[good, :3] = rgb[good]
    rgba[good, 3] = 220
    return Image.fromarray(rgba, mode="RGBA")

