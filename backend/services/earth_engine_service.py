"""Reusable Google Earth Engine connection, verification, and diagnostic service."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Optional

import config

logger = logging.getLogger("terralens.earthengine")

# Fixed verification region: Madhurawada, Visakhapatnam, India
TEST_LOCATION_NAME = "Madhurawada, Visakhapatnam, India"
TEST_LONGITUDE = 83.35
TEST_LATITUDE = 17.82
TEST_RADIUS_METERS = 1000

SENTINEL2_COLLECTION = "COPERNICUS/S2_SR_HARMONIZED"
SENTINEL2_REQUIRED_BANDS = ["B2", "B3", "B4", "B8", "B11", "SCL"]

DYNAMIC_WORLD_COLLECTION = "GOOGLE/DYNAMICWORLD/V1"
DYNAMIC_WORLD_PROB_BANDS = [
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
DYNAMIC_WORLD_REQUIRED_BANDS = [*DYNAMIC_WORLD_PROB_BANDS, "label"]

TEST_PERIODS = {
    "2019": ("2019-01-01", "2019-04-01"),
    "2026": ("2026-01-01", "2026-04-01"),
}

DIAGNOSTICS_FILE = config.DIAGNOSTICS_DIR / "earth_engine_check.json"

_PLACEHOLDER_PROJECTS = {"", "your_google_cloud_project_id", "your-project-id", "changeme"}

_state_lock = threading.Lock()
_initialized = False
_authenticated = False
_connected = False
_configured = False
_last_checked: Optional[str] = None
_last_error: Optional[dict[str, str]] = None
_cached_datasets: Optional[dict[str, Any]] = None
_cached_ee: Any = None
_sentinel2_map_lock = threading.Lock()
_sentinel2_map_id: Optional[dict[str, Any]] = None
_sentinel2_map_expires_at = 0.0
SENTINEL2_MAP_CACHE_SECONDS = 900


class EarthEngineUnavailable(RuntimeError):
    """Only predefined messages may reach job status and saved history."""

    messages = {
        "unavailable": "Earth Engine is unavailable. Check the server configuration.",
        "permission_denied": "Google denied Earth Engine access. Check the service account's Service Usage Consumer and Earth Engine Resource Viewer roles.",
        "api_disabled": "Enable the Earth Engine API in the backend's Google Cloud project.",
        "not_registered": "Check the Google Cloud project's Earth Engine registration and API status.",
        "quota_exceeded": "Earth Engine quota exceeded. Try again later.",
        "timeout": "Earth Engine timed out. Retry this search.",
        "network_error": "Could not connect to Earth Engine. Retry this search.",
        "missing_package": "The server is missing the Earth Engine package.",
    }

    def __init__(self, category: str):
        self.category = category if category in self.messages else "unavailable"
        super().__init__(self.messages[self.category])


class SatelliteTileError(RuntimeError):
    """Raised when Earth Engine cannot provide a Sentinel-2 map tile."""


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_configured(project_id: Optional[str] = None) -> bool:
    pid = (project_id if project_id is not None else config.EE_PROJECT).strip()
    return pid.lower() not in _PLACEHOLDER_PROJECTS


def classify_ee_error(exc: Exception) -> dict[str, str]:
    """Classify an Earth Engine exception into an actionable, secret-free error."""
    raw = str(exc)
    msg = raw.lower()

    if isinstance(exc, ImportError) or "no module named 'ee'" in msg:
        return {
            "category": "missing_package",
            "message": "The official 'earthengine-api' package is not installed.",
            "action": "Run: .\\venv\\Scripts\\python.exe -m pip install -r requirements-earthengine.txt",
        }
    if isinstance(exc, TimeoutError) or "timeout" in msg or "timed out" in msg:
        return {
            "category": "timeout",
            "message": "Earth Engine request timed out.",
            "action": "Check network stability or increase EE_TIMEOUT_SECONDS in backend/.env.",
        }
    if "not registered" in msg or "has not been used in project" in msg and "earth engine" in msg:
        return {
            "category": "not_registered",
            "message": "Google Cloud project is not registered for Earth Engine or API is disabled.",
            "action": "Register the project at https://code.earthengine.google.com/register and enable the Earth Engine API.",
        }
    if "disabled" in msg and ("api" in msg or "earthengine" in msg):
        return {
            "category": "api_disabled",
            "message": "Earth Engine API is disabled for the configured Google Cloud project.",
            "action": "Enable the Earth Engine API in Google Cloud Console for this project.",
        }
    if "please authorize" in msg or "no credentials" in msg or "credentials not found" in msg:
        return {
            "category": "missing_auth",
            "message": "Earth Engine authentication credentials were not found locally.",
            "action": "Run: .\\venv\\Scripts\\python.exe scripts/authenticate_earth_engine.py",
        }
    if "invalid_grant" in msg or "token has been expired" in msg or "reauthenticate" in msg or "unauthenticated" in msg:
        return {
            "category": "expired_auth",
            "message": "Earth Engine authorization has expired or been revoked.",
            "action": "Run: .\\venv\\Scripts\\python.exe scripts/authenticate_earth_engine.py --reauth",
        }
    if "permission" in msg or "403" in msg or "caller does not have permission" in msg:
        action = "Check Service Usage Consumer and Earth Engine Resource Viewer on the project for the backend identity."
        if "serviceusage.services.use" in msg or "serviceusageconsumer" in msg or "user_project_denied" in msg:
            action = "Grant Service Usage Consumer on the configured project to the backend identity."
        elif "earthengine.computations.create" in msg:
            action = "Grant Earth Engine Resource Viewer on the configured project to the backend identity."
        return {
            "category": "permission_denied",
            "message": "Google denied Earth Engine access to the backend identity.",
            "action": action,
        }
    if "quota" in msg or "429" in msg or "rate limit" in msg or "too many requests" in msg:
        return {
            "category": "quota_exceeded",
            "message": "Earth Engine quota or rate limit was exceeded.",
            "action": "Wait briefly before retrying diagnostic queries.",
        }
    if "project" in msg and ("invalid" in msg or "not found" in msg):
        return {
            "category": "invalid_project",
            "message": "Configured Google Cloud project ID appears invalid or inaccessible.",
            "action": "Verify EE_PROJECT in backend/.env matches your Google Cloud project ID.",
        }
    if any(tok in msg for tok in ("connection", "network", "dns", "name or service not known", "unreachable", "ssl")):
        return {
            "category": "network_error",
            "message": "Network connectivity failure while contacting Google Earth Engine.",
            "action": "Check internet access and proxy settings (SSL verification remains enabled).",
        }
    return {
        "category": "unknown_error",
        "message": "Unexpected error communicating with Earth Engine.",
        "action": "Inspect backend logs and verify Earth Engine configuration.",
    }


def _retry_transient(fn: Callable[[], Any], max_attempts: int = 3, base_delay: float = 0.5) -> Any:
    """Retry transient network failures with bounded exponential backoff."""
    last_exc: Optional[Exception] = None
    for attempt in range(1, max_attempts + 1):
        try:
            return fn()
        except Exception as exc:
            err = classify_ee_error(exc)
            if err["category"] not in {"network_error", "timeout"} or attempt == max_attempts:
                raise
            last_exc = exc
            delay = min(base_delay * (2 ** (attempt - 1)), 4.0)
            logger.warning(
                "Transient Earth Engine error (%s), retry %d/%d in %.1fs",
                err["category"],
                attempt,
                max_attempts,
                delay,
            )
            time.sleep(delay)
    if last_exc:
        raise last_exc


def _import_ee(ee_module: Any = None) -> Any:
    global _cached_ee
    if ee_module is not None:
        return ee_module
    if _cached_ee is not None:
        return _cached_ee
    import ee  # type: ignore

    _cached_ee = ee
    return ee


def reset_state() -> None:
    """Reset in-memory initialization/cache state (used mainly by tests)."""
    global _initialized, _authenticated, _connected, _configured, _last_checked, _last_error, _cached_datasets, _cached_ee, _sentinel2_map_id, _sentinel2_map_expires_at
    with _state_lock:
        _initialized = False
        _authenticated = False
        _connected = False
        _configured = False
        _last_checked = None
        _last_error = None
        _cached_datasets = None
        _cached_ee = None
    with _sentinel2_map_lock:
        _sentinel2_map_id = None
        _sentinel2_map_expires_at = 0.0


def get_sentinel2_map_tile(zoom: int, x: int, y: int) -> bytes:
    """Fetch a cloud-masked, recent Sentinel-2 true-color map tile."""
    global _sentinel2_map_id, _sentinel2_map_expires_at, _connected, _last_checked, _last_error

    status = initialize_earth_engine()
    if not status["initialized"]:
        raise SatelliteTileError("Earth Engine is not initialized for satellite imagery.")

    try:
        with _sentinel2_map_lock:
            now = time.monotonic()
            if _sentinel2_map_id is None or now >= _sentinel2_map_expires_at:
                ee = _import_ee()
                end_date = datetime.now(timezone.utc).date()
                start_date = end_date - timedelta(days=180)

                def mask_clouds(image: Any) -> Any:
                    scl = image.select("SCL")
                    clear_pixels = (
                        scl.neq(3)
                        .And(scl.neq(8))
                        .And(scl.neq(9))
                        .And(scl.neq(10))
                        .And(scl.neq(11))
                    )
                    return image.updateMask(clear_pixels)

                image = (
                    ee.ImageCollection(SENTINEL2_COLLECTION)
                    .filterDate(start_date.isoformat(), end_date.isoformat())
                    .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 80))
                    .map(mask_clouds)
                    .median()
                    .visualize(
                        bands=["B4", "B3", "B2"],
                        min=0,
                        max=3000,
                        gamma=1.2,
                    )
                )
                _sentinel2_map_id = image.getMapId({"format": "png"})
                _sentinel2_map_expires_at = now + SENTINEL2_MAP_CACHE_SECONDS

            map_id = _sentinel2_map_id

        tile = map_id["tile_fetcher"].fetch_tile(x, y, zoom)
        with _state_lock:
            _connected = True
            _last_checked = _now_iso()
            _last_error = None
        return tile
    except SatelliteTileError:
        raise
    except Exception as exc:
        error = classify_ee_error(exc)
        logger.warning(
            "Sentinel-2 tile request failed (%s)",
            error["category"],
        )
        raise SatelliteTileError(
            "Earth Engine could not provide satellite imagery."
        ) from exc


_EE_SCOPES = (
    "https://www.googleapis.com/auth/earthengine",
    "https://www.googleapis.com/auth/cloud-platform",
)


def _credentials_from_service_account_file(path: str) -> Any:
    from google.oauth2 import service_account

    return service_account.Credentials.from_service_account_file(path, scopes=_EE_SCOPES)


def _credentials_from_adc() -> Any:
    import google.auth

    credentials, _project = google.auth.default(scopes=list(_EE_SCOPES))
    return credentials


def initialize_earth_engine_client(ee: Any, project_id: str) -> None:
    """Initialize Earth Engine without interactive browser prompts.

    Order:
    1. GOOGLE_APPLICATION_CREDENTIALS service-account JSON (Render secret file).
    2. Application Default Credentials.
    3. Existing local Earth Engine user credentials.
    """
    cred_path = (config.GOOGLE_APPLICATION_CREDENTIALS or os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "")).strip()
    if cred_path:
        resolved = Path(cred_path)
        if not resolved.is_file():
            raise FileNotFoundError(
                "GOOGLE_APPLICATION_CREDENTIALS does not point to a readable credential file."
            )
        ee.Initialize(credentials=_credentials_from_service_account_file(str(resolved)), project=project_id)
        return

    try:
        ee.Initialize(credentials=_credentials_from_adc(), project=project_id)
        return
    except Exception:
        logger.debug("Application Default Credentials unavailable; using local Earth Engine credentials.")

    ee.Initialize(project=project_id)


def initialize_earth_engine(
    force: bool = False,
    project_id: Optional[str] = None,
    ee_module: Any = None,
) -> dict[str, Any]:
    """Lazily initialize Google Earth Engine using the configured project ID."""
    global _initialized, _authenticated, _connected, _configured, _last_checked, _last_error

    if not config.EE_ENABLED:
        return {
            "enabled": False,
            "configured": _is_configured(project_id),
            "initialized": False,
            "authenticated": False,
            "connected": False,
            "status": "disabled",
            "last_checked": _now_iso(),
            "error": None,
        }

    pid = (project_id if project_id is not None else config.EE_PROJECT).strip()
    if ee_module is not None and not pid:
        pid = "offline-test-project"
    if not _is_configured(pid):
        err = {
            "category": "missing_project",
            "message": "EE_PROJECT is not configured.",
            "action": "Set EE_PROJECT in backend/.env to your registered Google Cloud project ID.",
        }
        with _state_lock:
            _initialized = False
            _authenticated = False
            _connected = False
            _configured = False
            _last_checked = _now_iso()
            _last_error = err
        return {
            "enabled": config.EE_ENABLED,
            "configured": False,
            "initialized": False,
            "authenticated": False,
            "connected": False,
            "status": "unconfigured",
            "project_configured": False,
            "last_checked": _last_checked,
            "error": err,
        }

    with _state_lock:
        _configured = True
        if _initialized and not force:
            return {
                "enabled": config.EE_ENABLED,
                "configured": True,
                "initialized": _initialized,
                "authenticated": _authenticated,
                "connected": _connected,
                "status": "ready" if _connected else "initialized",
                "last_checked": _last_checked,
                "error": _last_error,
            }

    try:
        ee = _import_ee(ee_module)
        if ee_module is None:
            _retry_transient(lambda: initialize_earth_engine_client(ee, pid))
        else:
            _retry_transient(lambda: ee.Initialize(project=pid))
        with _state_lock:
            _initialized = True
            _authenticated = True
            _last_checked = _now_iso()
            _last_error = None
        logger.info("Earth Engine initialized for project %s", pid)
    except Exception as exc:
        err = classify_ee_error(exc)
        with _state_lock:
            _initialized = False
            _configured = True
            _authenticated = False if err["category"] in {"missing_auth", "expired_auth", "permission_denied"} else _authenticated
            _connected = False
            _last_checked = _now_iso()
            _last_error = err
        logger.warning("Earth Engine initialization failed (%s): %s", err["category"], err["message"])

    return get_earth_engine_status()


def check_earth_engine_access(
    force_init: bool = False,
    project_id: Optional[str] = None,
    ee_module: Any = None,
) -> dict[str, Any]:
    """Run a real server-side arithmetic check: ee.Number(42).getInfo() == 42."""
    global _connected, _last_checked, _last_error

    status = initialize_earth_engine(force=force_init, project_id=project_id, ee_module=ee_module)
    if not status["initialized"]:
        return {
            **status,
            "arithmetic_test": {"passed": False, "expected": 42, "actual": None},
        }

    t0 = time.perf_counter()
    try:
        ee = _import_ee(ee_module)
        result = _retry_transient(lambda: ee.Number(42).getInfo())
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        ok = result == 42
        with _state_lock:
            _connected = ok
            _last_checked = _now_iso()
            _last_error = None if ok else {
                "category": "unexpected_result",
                "message": f"Expected 42 from ee.Number(42).getInfo(), got {result!r}",
                "action": "Check Earth Engine API status and retry.",
            }
        return {
            **get_earth_engine_status(),
            "arithmetic_test": {
                "passed": ok,
                "expected": 42,
                "actual": result,
                "duration_ms": duration_ms,
            },
        }
    except Exception as exc:
        err = classify_ee_error(exc)
        with _state_lock:
            _connected = False
            _last_checked = _now_iso()
            _last_error = err
        return {
            **get_earth_engine_status(),
            "arithmetic_test": {
                "passed": False,
                "expected": 42,
                "actual": None,
                "duration_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            },
        }


def get_earth_engine_status() -> dict[str, Any]:
    """Return fast, cached Earth Engine status without issuing network calls."""
    configured = _configured or _is_configured()
    with _state_lock:
        if not config.EE_ENABLED:
            state = "disabled"
        elif not configured:
            state = "unconfigured"
        elif _connected:
            state = "ready"
        elif _initialized:
            state = "unverified"
        elif _last_error is not None:
            state = "failed"
        else:
            state = "unverified"

        return {
            "enabled": config.EE_ENABLED,
            "configured": configured,
            "initialized": _initialized,
            "authenticated": _authenticated,
            "connected": _connected,
            "status": state,
            "project_configured": configured,
            "last_checked": _last_checked,
            "error": _last_error,
        }


def _test_region(ee: Any) -> Any:
    return ee.Geometry.Point([TEST_LONGITUDE, TEST_LATITUDE]).buffer(TEST_RADIUS_METERS)


def _inspect_collection_period(
    ee: Any,
    collection_id: str,
    required_bands: list[str],
    start_date: str,
    end_date: str,
    region: Any,
    check_valid_pixels: bool = False,
) -> dict[str, Any]:
    col = ee.ImageCollection(collection_id).filterBounds(region).filterDate(start_date, end_date)
    count = int(_retry_transient(lambda: col.size().getInfo()))
    entry: dict[str, Any] = {
        "collection_id": collection_id,
        "start_date": start_date,
        "end_date_exclusive": end_date,
        "image_count": count,
        "example_image_id": None,
        "example_date": None,
        "cloud_cover_pct": None,
        "available_bands": [],
        "required_bands": required_bands,
        "missing_bands": list(required_bands),
        "all_required_bands_present": False,
        "valid_pixels_available": None,
    }
    if count == 0:
        entry["note"] = f"Zero matching scenes found in {start_date} to {end_date} (exclusive)."
        return entry

    first_img = col.first()
    meta = _retry_transient(
        lambda: ee.Dictionary({
            "id": first_img.get("system:index"),
            "time_start": first_img.get("system:time_start"),
            "cloud_pct": first_img.get("CLOUDY_PIXEL_PERCENTAGE"),
            "bands": first_img.bandNames(),
        }).getInfo()
    )

    bands = list(meta.get("bands") or [])
    missing = [b for b in required_bands if b not in bands]
    ts = meta.get("time_start")
    example_date = None
    if isinstance(ts, (int, float)):
        example_date = datetime.fromtimestamp(ts / 1000.0, tz=timezone.utc).strftime("%Y-%m-%d")

    entry.update({
        "example_image_id": meta.get("id"),
        "example_date": example_date,
        "cloud_cover_pct": meta.get("cloud_pct"),
        "available_bands": bands,
        "missing_bands": missing,
        "all_required_bands_present": len(missing) == 0,
    })

    if check_valid_pixels and "label" in bands:
        px_stats = _retry_transient(
            lambda: first_img.select("label")
            .reduceRegion(
                reducer=ee.Reducer.count(),
                geometry=region,
                scale=10,
                maxPixels=1_000_000,
            )
            .getInfo()
        )
        cnt = (px_stats or {}).get("label")
        entry["valid_pixel_count"] = cnt
        entry["valid_pixels_available"] = bool(cnt and cnt > 0)

    return entry


def verify_dataset_access(
    cache_result: bool = True,
    ee_module: Any = None,
) -> dict[str, Any]:
    """Verify Sentinel-2 and Dynamic World availability over Madhurawada for 2019 & 2026."""
    global _cached_datasets

    access = check_earth_engine_access(ee_module=ee_module)
    if not access["connected"]:
        return {
            "status": "unavailable",
            "mode": "earthengine",
            "verified_at": _now_iso(),
            "location": {
                "name": TEST_LOCATION_NAME,
                "longitude": TEST_LONGITUDE,
                "latitude": TEST_LATITUDE,
                "radius_meters": TEST_RADIUS_METERS,
            },
            "error": access.get("error"),
            "datasets": {},
        }

    ee = _import_ee(ee_module)
    region = _test_region(ee)
    t0 = time.perf_counter()

    datasets: dict[str, Any] = {
        "sentinel2": {
            "collection_id": SENTINEL2_COLLECTION,
            "required_bands": SENTINEL2_REQUIRED_BANDS,
            "periods": {},
        },
        "dynamic_world": {
            "collection_id": DYNAMIC_WORLD_COLLECTION,
            "required_bands": DYNAMIC_WORLD_REQUIRED_BANDS,
            "note": (
                "Dynamic World provides near-real-time model-predicted land-cover probabilities; "
                "it is not independently labelled ground-truth reference data."
            ),
            "periods": {},
        },
    }

    for label, (start_d, end_d) in TEST_PERIODS.items():
        datasets["sentinel2"]["periods"][label] = _inspect_collection_period(
            ee=ee,
            collection_id=SENTINEL2_COLLECTION,
            required_bands=SENTINEL2_REQUIRED_BANDS,
            start_date=start_d,
            end_date=end_d,
            region=region,
            check_valid_pixels=False,
        )
        datasets["dynamic_world"]["periods"][label] = _inspect_collection_period(
            ee=ee,
            collection_id=DYNAMIC_WORLD_COLLECTION,
            required_bands=DYNAMIC_WORLD_REQUIRED_BANDS,
            start_date=start_d,
            end_date=end_d,
            region=region,
            check_valid_pixels=True,
        )

    payload = {
        "status": "ok",
        "mode": "earthengine",
        "data_source": "Google Earth Engine Live API",
        "verified_at": _now_iso(),
        "duration_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        "location": {
            "name": TEST_LOCATION_NAME,
            "longitude": TEST_LONGITUDE,
            "latitude": TEST_LATITUDE,
            "radius_meters": TEST_RADIUS_METERS,
        },
        "datasets": datasets,
    }

    if cache_result:
        with _state_lock:
            _cached_datasets = payload
    return payload


def get_cached_datasets() -> Optional[dict[str, Any]]:
    """Return cached dataset verification info from memory or disk."""
    with _state_lock:
        if _cached_datasets is not None:
            return _cached_datasets
    if DIAGNOSTICS_FILE.exists():
        try:
            saved = json.loads(DIAGNOSTICS_FILE.read_text(encoding="utf-8"))
            if isinstance(saved, dict) and saved.get("datasets"):
                return {
                    "status": saved.get("status", "ok"),
                    "mode": "earthengine",
                    "data_source": saved.get("data_source", "Google Earth Engine Live API"),
                    "verified_at": saved.get("timestamp"),
                    "location": saved.get("location"),
                    "datasets": saved.get("datasets"),
                }
        except Exception:
            pass
    return None


def compute_test_ndvi(
    period_label: Optional[str] = None,
    dataset_report: Optional[dict[str, Any]] = None,
    ee_module: Any = None,
) -> dict[str, Any]:
    """Run a lightweight real-world Sentinel-2 mean NDVI check over Madhurawada."""
    access = check_earth_engine_access(ee_module=ee_module)
    if not access["connected"]:
        return {
            "status": "unavailable",
            "mode": "earthengine",
            "error": access.get("error"),
        }

    ee = _import_ee(ee_module)
    region = _test_region(ee)

    chosen_label = period_label
    if chosen_label is None and dataset_report:
        s2_periods = dataset_report.get("datasets", {}).get("sentinel2", {}).get("periods", {})
        for candidate in ("2026", "2019"):
            if s2_periods.get(candidate, {}).get("image_count", 0) > 0:
                chosen_label = candidate
                break
    if chosen_label not in TEST_PERIODS:
        chosen_label = "2026"

    start_date, end_date = TEST_PERIODS[chosen_label]
    t0 = time.perf_counter()

    def _mask_s2_scl(image: Any) -> Any:
        scl = image.select("SCL")
        # Exclude saturated/defective(1), cloud shadows(3), clouds(8,9), cirrus(10)
        mask = (
            scl.neq(1)
            .And(scl.neq(3))
            .And(scl.neq(8))
            .And(scl.neq(9))
            .And(scl.neq(10))
        )
        return image.updateMask(mask)

    col = (
        ee.ImageCollection(SENTINEL2_COLLECTION)
        .filterBounds(region)
        .filterDate(start_date, end_date)
    )
    img_count = int(_retry_transient(lambda: col.size().getInfo()))
    if img_count == 0:
        return {
            "status": "no_imagery",
            "mode": "earthengine",
            "dataset_id": SENTINEL2_COLLECTION,
            "location": TEST_LOCATION_NAME,
            "observation_period": {"start_date": start_date, "end_date_exclusive": end_date},
            "image_count": 0,
            "mean_ndvi": None,
            "valid_pixel_count": 0,
            "duration_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "message": "No Sentinel-2 scenes available in the selected period.",
        }

    masked_col = col.map(_mask_s2_scl)
    composite = masked_col.median().clip(region)
    ndvi = composite.normalizedDifference(["B8", "B4"]).rename("NDVI")

    stats = _retry_transient(
        lambda: ndvi.reduceRegion(
            reducer=ee.Reducer.mean().combine(reducer2=ee.Reducer.count(), sharedInputs=True),
            geometry=region,
            scale=20,
            maxPixels=1_000_000,
        ).getInfo()
    ) or {}

    mean_ndvi = stats.get("NDVI_mean")
    valid_count = stats.get("NDVI_count")
    duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    if mean_ndvi is None or not valid_count:
        return {
            "status": "no_valid_pixels",
            "mode": "earthengine",
            "dataset_id": SENTINEL2_COLLECTION,
            "location": TEST_LOCATION_NAME,
            "observation_period": {"start_date": start_date, "end_date_exclusive": end_date},
            "image_count": img_count,
            "mean_ndvi": None,
            "valid_pixel_count": 0,
            "duration_ms": duration_ms,
            "message": "No valid unmasked pixels remained after cloud masking.",
        }

    return {
        "status": "ok",
        "mode": "earthengine",
        "dataset_id": SENTINEL2_COLLECTION,
        "location": TEST_LOCATION_NAME,
        "observation_period": {"start_date": start_date, "end_date_exclusive": end_date},
        "image_count": img_count,
        "mean_ndvi": round(float(mean_ndvi), 4),
        "valid_pixel_count": int(valid_count),
        "scale_meters": 20,
        "duration_ms": duration_ms,
    }


def save_diagnostics(payload: dict[str, Any]) -> None:
    """Persist sanitized Earth Engine diagnostics without credentials."""
    config.DIAGNOSTICS_DIR.mkdir(parents=True, exist_ok=True)
    DIAGNOSTICS_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def get_connection_diagnostics(
    run_ndvi: bool = True,
    ee_module: Any = None,
) -> dict[str, Any]:
    """Execute full Earth Engine connectivity, dataset, and NDVI diagnostics."""
    t_total = time.perf_counter()
    access = check_earth_engine_access(ee_module=ee_module)
    if not access["connected"]:
        payload = {
            "timestamp": _now_iso(),
            "status": access["status"],
            "mode": "earthengine",
            "data_source": "Google Earth Engine Live API",
            "connection": access,
            "datasets": {},
            "ndvi_check": None,
            "total_duration_ms": round((time.perf_counter() - t_total) * 1000.0, 2),
        }
        save_diagnostics(payload)
        return payload

    dataset_report = verify_dataset_access(cache_result=True, ee_module=ee_module)
    ndvi_result = compute_test_ndvi(dataset_report=dataset_report, ee_module=ee_module) if run_ndvi else None

    payload = {
        "timestamp": _now_iso(),
        "status": "ready" if dataset_report.get("status") == "ok" else "degraded",
        "mode": "earthengine",
        "data_source": "Google Earth Engine Live API",
        "location": dataset_report.get("location"),
        "connection": access,
        "datasets": dataset_report.get("datasets", {}),
        "ndvi_check": ndvi_result,
        "total_duration_ms": round((time.perf_counter() - t_total) * 1000.0, 2),
    }
    save_diagnostics(payload)
    return payload
