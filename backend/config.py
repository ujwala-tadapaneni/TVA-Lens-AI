"""Configuration and constants for the TerraLens AI backend."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DATA_MODE = os.getenv("DATA_MODE", "simulated").strip().lower() or "simulated"
if DATA_MODE != "simulated":
    # Mission 01 operates strictly in simulated mode unless overridden later.
    DATA_MODE = "simulated"

EE_PROJECT = os.getenv("EE_PROJECT", "").strip()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "").strip()

_raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
ALLOWED_ORIGINS = [
    origin.strip() for origin in _raw_origins.split(",") if origin.strip()
]

DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

MIN_YEAR = 2019
MAX_YEAR = 2026
SUPPORTED_YEARS = list(range(MIN_YEAR, MAX_YEAR + 1))

MIN_RADIUS_KM = 0.1
MAX_RADIUS_KM = 2.5
MAX_AREA_KM2 = 25.0  # Slightly above pi * 2.5^2 (~19.63 km^2) for bounding polygons
MAX_CONCURRENT_ANALYSES = 4
GRID_SIZE = 128  # 128x128 pixel simulation grid

APPROVED_OUTPUT_FILES = frozenset({
    "before.png",
    "after.png",
    "vegetation_loss.png",
    "vegetation_gain.png",
    "urban_expansion.png",
    "agricultural_loss.png",
    "water_loss.png",
    "water_gain.png",
    "bare_ground_changes.png",
    "changed.png",
    "uncertain.png",
})

LAYER_DESCRIPTIONS = {
    "before": ("before.png", "Before satellite image"),
    "after": ("after.png", "After satellite image"),
    "vegetation_loss": ("vegetation_loss.png", "Vegetation loss"),
    "vegetation_gain": ("vegetation_gain.png", "Vegetation gain"),
    "urban_expansion": ("urban_expansion.png", "Urban expansion"),
    "agricultural_loss": ("agricultural_loss.png", "Agricultural loss"),
    "water_loss": ("water_loss.png", "Water loss"),
    "water_gain": ("water_gain.png", "Water gain"),
    "bare_ground_changes": ("bare_ground_changes.png", "Bare ground changes"),
    "changed": ("changed.png", "Total changes"),
    "uncertain": ("uncertain.png", "Uncertain regions"),
}

SUGGESTED_REGIONS = [
    {
        "name": "Visakhapatnam",
        "latitude": 17.6868,
        "longitude": 83.2185,
        "default_radius_km": 1.5,
        "description": "Coastal port city experiencing urban expansion and shoreline dynamics.",
    },
    {
        "name": "Madhurawada",
        "latitude": 17.82,
        "longitude": 83.35,
        "default_radius_km": 1.0,
        "description": "Rapidly developing IT and residential corridor north of Visakhapatnam.",
    },
    {
        "name": "Rushikonda",
        "latitude": 17.7825,
        "longitude": 83.3855,
        "default_radius_km": 1.0,
        "description": "Coastal hill and beach zone with mixed vegetation and built-up changes.",
    },
]

