"""Centralized configuration and constants for the TerraLens AI backend."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")


def parse_bool(value: str | None, default: bool = False) -> bool:
    """Parse common boolean environment strings strictly."""
    if value is None or value.strip() == "":
        return default
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ValueError(
        f"Invalid boolean environment value: {value!r}. "
        "Expected one of: true, false, 1, 0, yes, no, on, off."
    )


def parse_positive_int(value: str | None, default: int, name: str) -> int:
    if value is None or value.strip() == "":
        return default
    try:
        parsed = int(value.strip())
    except ValueError as exc:
        raise ValueError(f"{name} must be a positive integer, got {value!r}") from exc
    if parsed <= 0:
        raise ValueError(f"{name} must be greater than 0, got {parsed}")
    return parsed


def parse_float_range(value: str | None, default: float, name: str, lo: float, hi: float) -> float:
    if value is None or value.strip() == "":
        return default
    try:
        parsed = float(value.strip())
    except ValueError as exc:
        raise ValueError(f"{name} must be a float, got {value!r}") from exc
    if not (lo <= parsed <= hi):
        raise ValueError(f"{name} must be between {lo} and {hi}, got {parsed}")
    return parsed


def parse_data_mode(value: str | None) -> str:
    mode = (value or "simulated").strip().lower()
    if mode not in {"simulated", "earthengine"}:
        raise ValueError(
            f"Invalid DATA_MODE: {value!r}. Supported values are 'simulated' and 'earthengine'."
        )
    return mode


APP_NAME = os.getenv("APP_NAME", "TVA Lens AI").strip() or "TVA Lens AI"
APP_ENV = os.getenv("APP_ENV", "development").strip().lower() or "development"
HOST = os.getenv("HOST", "127.0.0.1").strip() or "127.0.0.1"
PORT = parse_positive_int(os.getenv("PORT"), default=8000, name="PORT")
PIPELINE_VERSION = "1.0.0"

DATA_MODE = parse_data_mode(os.getenv("DATA_MODE", "simulated"))
EE_PROJECT = os.getenv("EE_PROJECT", "").strip()
EE_ENABLED = parse_bool(os.getenv("EE_ENABLED"), default=True)
EE_TIMEOUT_SECONDS = parse_positive_int(os.getenv("EE_TIMEOUT_SECONDS"), default=60, name="EE_TIMEOUT_SECONDS")
GOOGLE_APPLICATION_CREDENTIALS = os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "").strip()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "").strip()

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
AUTH_SECRET = os.getenv("AUTH_SECRET", "").strip()
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1").strip()
AWS_S3_BUCKET = os.getenv("AWS_S3_BUCKET", "").strip()
STORAGE_MODE = os.getenv("STORAGE_MODE", "local").strip().lower() or "local"
SUPABASE_ARCHIVE_MAX_BYTES = parse_positive_int(
    os.getenv("SUPABASE_ARCHIVE_MAX_BYTES"),
    default=48 * 1024 * 1024,
    name="SUPABASE_ARCHIVE_MAX_BYTES",
)
if SUPABASE_ARCHIVE_MAX_BYTES > 128 * 1024 * 1024:
    raise ValueError("SUPABASE_ARCHIVE_MAX_BYTES must not exceed 128 MiB.")

MIN_CLASS_PROBABILITY = parse_float_range(
    os.getenv("MIN_CLASS_PROBABILITY"), default=0.50, name="MIN_CLASS_PROBABILITY", lo=0.0, hi=1.0
)
MIN_VALID_OBSERVATIONS = parse_positive_int(
    os.getenv("MIN_VALID_OBSERVATIONS"), default=2, name="MIN_VALID_OBSERVATIONS"
)
CACHE_ENABLED = parse_bool(os.getenv("CACHE_ENABLED"), default=True)

_raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
# Preserve existing local and custom domains when adding the hosted frontend.
_frontend_origin = os.getenv("FRONTEND_ORIGIN", "").strip().rstrip("/")
if _frontend_origin:
    _raw_origins += "," + _frontend_origin
ALLOWED_ORIGINS = [
    origin.strip() for origin in _raw_origins.split(",") if origin.strip()
]

DATA_DIR = BASE_DIR / (".terralens-private" if STORAGE_MODE == "supabase" else "data")
DATA_DIR.mkdir(parents=True, exist_ok=True)
DIAGNOSTICS_DIR = DATA_DIR / "diagnostics"
DIAGNOSTICS_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR = DATA_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
REFERENCE_LABELS_DIR = DATA_DIR / "reference_labels"
REFERENCE_LABELS_DIR.mkdir(parents=True, exist_ok=True)
REPORTS_DIR = DATA_DIR / "reports"
REPORTS_DIR.mkdir(parents=True, exist_ok=True)

MIN_YEAR = 2019
MAX_YEAR = 2026
SUPPORTED_YEARS = list(range(MIN_YEAR, MAX_YEAR + 1))

MIN_RADIUS_KM = 0.1
MAX_RADIUS_KM = parse_float_range(
    os.getenv("MAX_RADIUS_KM"), default=2.5, name="MAX_RADIUS_KM", lo=0.5, hi=5.0
)
MAX_BOUNDING_BOX_KM = parse_float_range(
    os.getenv("MAX_BOUNDING_BOX_KM"), default=6.0, name="MAX_BOUNDING_BOX_KM", lo=1.0, hi=12.0
)
MAX_AREA_KM2 = 25.0
MAX_CONCURRENT_ANALYSES = 4
GRID_SIZE = 128
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB CSV/GeoJSON upload limit

# Dynamic World V1 official 9-class schema
DW_CLASSES = {
    0: "water",
    1: "trees",
    2: "grass",
    3: "flooded_vegetation",
    4: "crops",
    5: "shrub_and_scrub",
    6: "built",
    7: "bare",
    8: "snow_and_ice",
}
DW_CLASS_NAMES = [DW_CLASSES[i] for i in range(9)]

# Explicit grouped class sets
VEGETATION_CLASS_IDS = (1, 2, 3, 5)  # trees, grass, flooded_vegetation, shrub_and_scrub
TREE_CLASS_IDS = (1,)
URBAN_CLASS_IDS = (6,)
AGRICULTURE_CLASS_IDS = (4,)
WATER_CLASS_IDS = (0,)
BARE_CLASS_IDS = (7,)

# Overlay color palette (hex -> RGBA)
OVERLAY_HEX_COLORS = {
    "vegetation_loss": "#EF4444",
    "vegetation_gain": "#22C55E",
    "urban_expansion": "#F97316",
    "water_loss": "#EAB308",
    "water_gain": "#0EA5E9",
    "agricultural_loss": "#A855F7",
    "agricultural_gain": "#10B981",
    "bare_change": "#B08968",
    "bare_ground_changes": "#B08968",
    "tree_loss": "#DC2626",
    "tree_gain": "#16A34A",
    "changed": "#EF4444",
    "uncertain": "#94A3B8",
}

LAYER_DESCRIPTIONS = {
    "before": ("before.png", "Before satellite image", None),
    "after": ("after.png", "After satellite image", None),
    "before_classes": ("before_classes.png", "Before land cover classes", None),
    "after_classes": ("after_classes.png", "After land cover classes", None),
    "before_ndvi": ("before_ndvi.png", "Before NDVI", None),
    "after_ndvi": ("after_ndvi.png", "After NDVI", None),
    "ndvi_difference": ("ndvi_difference.png", "NDVI difference", None),
    "before_ndwi": ("before_ndwi.png", "Before NDWI", None),
    "after_ndwi": ("after_ndwi.png", "After NDWI", None),
    "before_ndbi": ("before_ndbi.png", "Before NDBI", None),
    "after_ndbi": ("after_ndbi.png", "After NDBI", None),
    "vegetation_loss": ("vegetation_loss.png", "Vegetation loss", "#EF4444"),
    "vegetation_gain": ("vegetation_gain.png", "Vegetation gain", "#22C55E"),
    "urban_expansion": ("urban_expansion.png", "Urban expansion", "#F97316"),
    "water_loss": ("water_loss.png", "Water loss", "#EAB308"),
    "water_gain": ("water_gain.png", "Water gain", "#0EA5E9"),
    "agricultural_loss": ("agricultural_loss.png", "Agricultural loss", "#A855F7"),
    "agricultural_gain": ("agricultural_gain.png", "Agricultural gain", "#10B981"),
    "bare_change": ("bare_change.png", "Bare land change", "#B08968"),
    "bare_ground_changes": ("bare_ground_changes.png", "Bare ground changes", "#B08968"),
    "tree_loss": ("tree_loss.png", "Tree cover loss", "#DC2626"),
    "tree_gain": ("tree_gain.png", "Tree cover gain", "#16A34A"),
    "changed": ("changed.png", "Total changes", "#EF4444"),
    "uncertain": ("uncertain.png", "Uncertain regions", "#94A3B8"),
}

APPROVED_OUTPUT_FILES = frozenset(fname for fname, _desc, _color in LAYER_DESCRIPTIONS.values())

SUGGESTED_REGIONS = [
    {
        "name": "Madhurawada",
        "latitude": 17.82,
        "longitude": 83.35,
        "default_radius_km": 1.0,
        "description": "Rapidly developing IT and residential corridor north of Visakhapatnam.",
    },
    {
        "name": "Visakhapatnam",
        "latitude": 17.6868,
        "longitude": 83.2185,
        "default_radius_km": 1.5,
        "description": "Coastal port city experiencing urban expansion and shoreline dynamics.",
    },
    {
        "name": "Rushikonda",
        "latitude": 17.7810,
        "longitude": 83.3850,
        "default_radius_km": 1.0,
        "description": "Coastal hill and beach zone with mixed vegetation and built-up changes.",
    },
    {
        "name": "Anandapuram",
        "latitude": 17.8935,
        "longitude": 83.3680,
        "default_radius_km": 1.0,
        "description": "Peri-urban agricultural and highway corridor north of Madhurawada.",
    },
    {
        "name": "Hyderabad",
        "latitude": 17.4401,
        "longitude": 78.3489,
        "default_radius_km": 1.5,
        "description": "HITEC City & Gachibowli urban growth and lake edge monitoring zone.",
    },
    {
        "name": "Bengaluru",
        "latitude": 12.9716,
        "longitude": 77.5946,
        "default_radius_km": 1.5,
        "description": "Dense metropolitan core with lake encroachment and canopy monitoring.",
    },
    {
        "name": "Vijayawada",
        "latitude": 16.5062,
        "longitude": 80.6480,
        "default_radius_km": 1.5,
        "description": "Krishna river basin urban and agricultural transition region.",
    },
    {
        "name": "Chennai",
        "latitude": 13.0827,
        "longitude": 80.2707,
        "default_radius_km": 1.5,
        "description": "Coastal metropolitan region with wetland and urban expansion monitoring.",
    },
]
