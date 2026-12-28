"""FastAPI entrypoint for the TerraLens AI backend."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
import httpx
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, Request, BackgroundTasks, FastAPI, File, HTTPException, Path as ApiPath, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

import config
from analysis import (
    analyze_boundary_intersection,
    compute_cache_key,
    export_metrics_csv,
    list_analysis_history,
    lookup_cached_analysis_id,
    inspect_pixel,
    read_status,
    run_analysis,
    write_status,
)
from config import (
    ALLOWED_ORIGINS,
    APPROVED_OUTPUT_FILES,
    DATA_DIR,
    MAX_AREA_KM2,
    MAX_CONCURRENT_ANALYSES,
    MAX_RADIUS_KM,
    MAX_UPLOAD_BYTES,
    MAX_YEAR,
    MIN_RADIUS_KM,
    MIN_YEAR,
    SUGGESTED_REGIONS,
    SUPPORTED_YEARS,
)
from supabase_history import History
from models import AnalyzeRequest, BoundaryRequest, ChatRequest, LoginRequest, RegisterRequest, TimelineRequest
from report import build_analysis_pdf
from services import account_service, ai_service, auth_service, earth_engine_service as ee_service
from services.validation_service import (
    build_blind_review_pdf,
    evaluate_reference_csv,
    load_blind_samples,
    submit_reviewed_labels,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("terralens.api")
logging.getLogger("httpx").setLevel(logging.WARNING)

SAFE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")

_jobs_lock = threading.Lock()
_active_jobs: set[str] = set()
_active_jobs_by_owner: dict[str, set[str]] = {}
MAX_CONCURRENT_PER_USER = 2
_ee_test_lock = threading.Lock()
_last_ee_test_ts: float = 0.0
EE_TEST_COOLDOWN_SECONDS = 5.0

app = FastAPI(
    title=config.APP_NAME,
    description="Satellite Image-Based Land Transformation Detection and Environmental Impact Analysis API",
    version=config.PIPELINE_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


def _validate_analysis_id(analysis_id: str) -> Path:
    if not SAFE_ID_PATTERN.match(analysis_id):
        raise HTTPException(status_code=404, detail="Analysis not found")
    analysis_dir = (DATA_DIR / analysis_id).resolve()
    if not analysis_dir.is_relative_to(DATA_DIR.resolve()) or not analysis_dir.exists():
        raise HTTPException(status_code=404, detail="Analysis not found")
    return analysis_dir


def _load_status(analysis_dir: Path) -> dict[str, Any]:
    status_file = analysis_dir / "status.json"
    if not status_file.exists():
        raise HTTPException(status_code=404, detail="Analysis status not found")
    return read_status(analysis_dir)


def _require_completed(analysis_id: str) -> Path:
    analysis_dir = _validate_analysis_id(analysis_id)
    status = _load_status(analysis_dir)
    state = status.get("status")
    if state == "processing":
        raise HTTPException(status_code=409, detail="Analysis is still processing")
    if state == "failed":
        raise HTTPException(
            status_code=409,
            detail=f"Analysis failed: {status.get('error', 'unknown error')}",
        )
    if state != "completed":
        raise HTTPException(status_code=409, detail="Analysis is incomplete")
    return analysis_dir


CLOUD = History.configured()


def save_snapshot(owner: str, analysis_id: str) -> None:
    folder = DATA_DIR / analysis_id
    (folder / "metrics.csv").write_text(export_metrics_csv(analysis_id), encoding="utf-8")
    build_blind_review_pdf(analysis_id)
    pdf = build_analysis_pdf(analysis_id, force_rebuild=True).read_bytes()
    CLOUD.finish(owner, folder, pdf, get_validation(analysis_id))


def _public_failure(code: str | None) -> str:
    # Never copy untrusted upstream exceptions into Supabase or polling responses.
    if code == "snapshot_failed":
        return "Analysis completed, but the report could not be generated or saved. Retry this search."
    return ee_service.EarthEngineUnavailable.messages.get(code, "Analysis failed. Retry this search.")


def _background_runner(analysis_id: str, req: AnalyzeRequest, mode: str, owner: str | None) -> None:
    failure = "Analysis failed. Retry this search."
    code = "analysis_failed"
    try:
        logger.info("Starting %s analysis %s", mode, analysis_id)
        run_analysis(analysis_id, req, mode=mode)
        if CLOUD:
            result = _load_status(DATA_DIR / analysis_id)
            if result["status"] != "completed":
                code = result.get("error_code", code)
                failure = _public_failure(code)
                raise RuntimeError(failure)
            code = "snapshot_failed"
            failure = _public_failure(code)
            save_snapshot(owner, analysis_id)
        logger.info("Finished %s analysis %s", mode, analysis_id)
    except Exception as exc:
        if not CLOUD:
            raise
        logger.error("Analysis %s failed. %s", analysis_id, failure)
        write_status(DATA_DIR / analysis_id, {
            "analysis_id": analysis_id, "status": "failed", "mode": mode,
            "progress": 100, "stage": "Failed", "error": failure, "error_code": code,
        })
        try:
            CLOUD.failed(owner, analysis_id, failure)
        except HTTPException:
            logger.error("Could not update remote status for %s", analysis_id)
    finally:
        with _jobs_lock:
            _active_jobs.discard(analysis_id)
            owner_key = owner or "local"
            if owner_key in _active_jobs_by_owner:
                _active_jobs_by_owner[owner_key].discard(analysis_id)
                if not _active_jobs_by_owner[owner_key]:
                    _active_jobs_by_owner.pop(owner_key, None)


@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
@app.get("/healthz", include_in_schema=False)
def liveness() -> dict[str, str]:
    """Fast process check independent of external APIs. Use /api/health for diagnostics."""
    return {"service": config.APP_NAME, "status": "running", "health": "/api/health"}


@app.post("/api/auth/register", status_code=201)
def auth_register(req: RegisterRequest) -> dict[str, Any]:
    """Create a new user account in Supabase `users` table (or local SQLite fallback)."""
    try:
        return auth_service.register_user(req.email, req.password, req.full_name)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Registration failed")
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from exc


@app.post("/api/auth/login")
def auth_login(req: LoginRequest) -> dict[str, Any]:
    """Authenticate an existing user account and return a bearer token."""
    try:
        return auth_service.login_user(req.email, req.password)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Login failed")
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from exc


@app.get("/api/auth/me")
def auth_me(authorization: str = Header(default="")) -> dict[str, Any]:
    """Return the authenticated user's profile from a bearer token."""
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    token = authorization[7:].strip()
    try:
        return {"user": auth_service.get_current_user_from_token(token)}
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


@app.get("/api/health")
def get_health() -> dict[str, Any]:
    with _jobs_lock:
        active_count = len(_active_jobs)
    ee_status = ee_service.get_earth_engine_status()
    storage_status = CLOUD.check_connection() if CLOUD else {
        "database_connected": False,
        "storage_connected": False,
    }
    healthy = not CLOUD or (
        CLOUD.is_configured
        and storage_status["database_connected"]
        and storage_status["storage_connected"]
    )
    return {
        "status": "ok" if healthy else "degraded",
        "service": config.APP_NAME,
        "storage_mode": "supabase" if CLOUD else "local",
        "supabase_configured": bool(CLOUD and CLOUD.is_configured),
        **storage_status,
        "mode": config.DATA_MODE,
        "pipeline_version": config.PIPELINE_VERSION,
        "supported_years": {"min": MIN_YEAR, "max": MAX_YEAR},
        "geographical_limits": {
            "min_radius_km": MIN_RADIUS_KM,
            "max_radius_km": MAX_RADIUS_KM,
            "max_area_km2": MAX_AREA_KM2,
        },
        "capacity": {
            "active_jobs": active_count,
            "max_concurrent_jobs": MAX_CONCURRENT_ANALYSES,
        },
        "earth_engine": {
            "enabled": ee_status["enabled"],
            "configured": ee_status["configured"],
            "connected": ee_status["connected"],
            "status": ee_status["status"],
        },
    }


@app.get("/api/satellite/tiles/{z}/{x}/{y}.png", summary="Get a recent Sentinel-2 satellite map tile")
async def get_satellite_tile(
    z: int = ApiPath(ge=0, le=19),
    x: int = ApiPath(ge=0),
    y: int = ApiPath(ge=0),
) -> Response:
    tile_limit = 1 << z
    if x >= tile_limit or y >= tile_limit:
        raise HTTPException(status_code=404, detail="Satellite tile not found")

    try:
        tile = await asyncio.to_thread(ee_service.get_sentinel2_map_tile, z, x, y)
    except ee_service.SatelliteTileError as exc:
        logger.warning("Satellite tile unavailable: %s", exc)
        raise HTTPException(
            status_code=503,
            detail="Satellite imagery is temporarily unavailable.",
        ) from exc

    return Response(
        content=tile,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=900"},
    )


@app.get("/api/earth-engine/status")
def get_earth_engine_status_endpoint() -> dict[str, Any]:
    return ee_service.get_earth_engine_status()


@app.get("/api/earth-engine/datasets")
def get_earth_engine_datasets_endpoint() -> dict[str, Any]:
    cached = ee_service.get_cached_datasets()
    if cached is None:
        return {
            "status": "unverified",
            "mode": "earthengine",
            "message": "Dataset verification has not been run yet. Call POST /api/earth-engine/test or run scripts/verify_earth_engine.py.",
            "datasets": {},
        }
    return cached


@app.post("/api/earth-engine/test")
async def run_earth_engine_test_endpoint() -> dict[str, Any]:
    global _last_ee_test_ts
    with _ee_test_lock:
        now = time.monotonic()
        elapsed = now - _last_ee_test_ts
        if _last_ee_test_ts > 0 and elapsed < EE_TEST_COOLDOWN_SECONDS:
            retry_after = round(EE_TEST_COOLDOWN_SECONDS - elapsed, 1)
            raise HTTPException(
                status_code=429,
                detail=f"Earth Engine diagnostic test cooldown active. Retry in {retry_after}s.",
            )
        _last_ee_test_ts = now
    return await asyncio.to_thread(ee_service.get_connection_diagnostics, True)


@app.get("/api/regions")
def get_regions() -> dict[str, Any]:
    return {"regions": SUGGESTED_REGIONS}


@app.get("/api/geocode")
async def geocode_location(q: str = Query(..., min_length=2, max_length=120)) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=10.0, trust_env=True, follow_redirects=True) as client:
            response = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={"q": q, "format": "jsonv2", "limit": 8, "addressdetails": 1},
                headers={"User-Agent": "TerraLens-AI/1.0 (IGNITE 2026)"},
            )
            response.raise_for_status()
            items = response.json()
        results = []
        for item in items:
            results.append({
                "name": item.get("display_name", "").split(",")[0],
                "display_name": item.get("display_name", ""),
                "latitude": float(item["lat"]),
                "longitude": float(item["lon"]),
            })
        return {"results": results}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Geocoding unavailable: {exc.__class__.__name__}") from exc


@app.get("/api/dates")
def get_dates() -> dict[str, Any]:
    return {
        "years": SUPPORTED_YEARS,
        "min_year": MIN_YEAR,
        "max_year": MAX_YEAR,
    }


def owned(request: Request, key: str) -> None:
    owner = request.state.owner
    row = CLOUD.find(owner, key)
    request.state.row = row
    if request.scope["route"].name in {"get_status", "get_report", "get_archive", "get_history_item"}:
        return
    if row["status"] != "completed":
        raise HTTPException(409, "Analysis unavailable")
    CLOUD.restore(owner, row, DATA_DIR / key)


def authorize(request: Request) -> None:
    request.state.owner = None
    auth = request.headers.get("authorization", "")
    if not CLOUD:
        if auth:
            raise HTTPException(503, "Cloud storage is disabled on this backend")
        return
    scheme, _, token = auth.partition(" ")
    if scheme.lower() != "bearer":
        raise HTTPException(401, "Sign in to TerraLens")
    request.state.owner = CLOUD.user(token)
    if "analysis_id" in request.path_params:
        owned(request, request.path_params["analysis_id"])


private = APIRouter(dependencies=[Depends(authorize)])


@app.middleware("http")
async def private_cache(request: Request, call_next):
    response = await call_next(request)
    if CLOUD and not request.url.path.startswith("/api/satellite/tiles/"):
        response.headers["Cache-Control"] = "private, no-store"
    return response


def download(request: Request, name: str, mime: str, extension: str) -> Response:
    row = request.state.row
    content = CLOUD.download(request.state.owner, row, name)
    filename = f"terralens-{row['analysis_id']}.{extension}"
    return Response(content, media_type=mime,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@private.get("/api/account/profile")
def api_get_profile(request: Request) -> dict[str, Any]:
    return account_service.get_profile(CLOUD, request.state.owner)


@private.put("/api/account/profile")
def api_update_profile(request: Request, payload: dict[str, Any]) -> dict[str, Any]:
    return account_service.update_profile(CLOUD, request.state.owner, payload)


@private.get("/api/account/preferences")
def api_get_preferences(request: Request) -> dict[str, Any]:
    return account_service.get_preferences(CLOUD, request.state.owner)


@private.put("/api/account/preferences")
def api_update_preferences(request: Request, payload: dict[str, Any]) -> dict[str, Any]:
    return account_service.update_preferences(CLOUD, request.state.owner, payload)


@private.get("/api/account/saved-locations")
def api_list_saved_locations(request: Request) -> dict[str, Any]:
    items = account_service.list_saved_locations(CLOUD, request.state.owner)
    return {"count": len(items), "locations": items}


@private.post("/api/account/saved-locations", status_code=201)
def api_create_saved_location(request: Request, payload: dict[str, Any]) -> dict[str, Any]:
    return account_service.create_saved_location(CLOUD, request.state.owner, payload)


@private.patch("/api/account/saved-locations/{loc_id}")
def api_update_saved_location(request: Request, loc_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    return account_service.update_saved_location(CLOUD, request.state.owner, loc_id, payload)


@private.delete("/api/account/saved-locations/{loc_id}")
def api_delete_saved_location(request: Request, loc_id: str) -> dict[str, Any]:
    return account_service.delete_saved_location(CLOUD, request.state.owner, loc_id)


@private.get("/api/account/summary")
def api_account_summary(request: Request) -> dict[str, Any]:
    local_items = [] if CLOUD else list_analysis_history()
    return account_service.build_account_summary(CLOUD, request.state.owner, local_items)


@private.patch("/api/history/{analysis_id}")
def rename_history_item(request: Request, analysis_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    new_name = str(payload.get("location", "")).strip()[:120]
    if not new_name:
        raise HTTPException(422, "location name must not be empty")
    if CLOUD:
        CLOUD.update(request.state.owner, analysis_id, {"location": new_name})
        return {"analysis_id": analysis_id, "location": new_name}
    analysis_dir = _validate_analysis_id(analysis_id)
    for fname in ("request.json", "results.json"):
        p = analysis_dir / fname
        if p.exists():
            d = json.loads(p.read_text(encoding="utf-8"))
            d["location"] = new_name
            p.write_text(json.dumps(d, indent=2), encoding="utf-8")
    return {"analysis_id": analysis_id, "location": new_name}


@private.delete("/api/history/{analysis_id}")
def delete_history_item(request: Request, analysis_id: str) -> dict[str, Any]:
    import shutil
    if CLOUD:
        CLOUD.call(
            "DELETE",
            "/rest/v1/terralens_searches",
            params={"analysis_id": f"eq.{analysis_id}", "owner_id": f"eq.{request.state.owner}"},
            headers={"Prefer": "return=representation"},
        )
    analysis_dir = DATA_DIR / analysis_id
    if analysis_dir.exists() and SAFE_ID_PATTERN.match(analysis_id):
        shutil.rmtree(analysis_dir, ignore_errors=True)
    return {"deleted": True, "analysis_id": analysis_id}


@private.get("/api/history/{analysis_id}/archive")
def get_archive(request: Request, analysis_id: str) -> Response:
    if not CLOUD:
        raise HTTPException(404, "Cloud history is disabled")
    return download(request, "archive", "application/zip", "zip")


@private.get("/api/history/{analysis_id}")
def get_history_item(request: Request, analysis_id: str) -> dict[str, Any]:
    row = request.state.row
    return {
        "analysis_id": row["analysis_id"],
        "created_at": row.get("created_at"),
        "finished_at": row.get("finished_at"),
        "location": row["location"],
        "mode": row["mode"],
        "status": row["status"],
        "request_data": row["request_data"],
        "results": row.get("results"),
        "validation": row.get("validation"),
        "hotspots": row.get("hotspots"),
        "error_message": row.get("error_message"),
        "report_available": bool(row.get("report_path")),
    }


@private.get("/api/history")
def get_history(request: Request, limit: int = Query(25, ge=1, le=100),
                offset: int = Query(0, ge=0),
                search: str | None = Query(None, max_length=100),
                status: str | None = Query(None, pattern="^(processing|completed|failed)$"),
                year: int | None = Query(None, ge=MIN_YEAR, le=MAX_YEAR),
                mode: str | None = Query(None, pattern="^(simulated|earthengine)$"),
                selection_type: str | None = Query(None, pattern="^(radius|polygon)$")) -> dict[str, Any]:
    if CLOUD:
        safe_search = re.sub(r"[^\w\s'-]", " ", search or "", flags=re.UNICODE).strip()[:100]
        rows = CLOUD.history(
            request.state.owner, limit + 1, offset, safe_search or None,
            status, year, mode, selection_type,
        )
        for row in rows:
            for field in ("start_year", "end_year"):
                row[field] = row["request_data"].get(field)
            metrics = (row.get("results") or {}).get("metrics") or {}
            row["total_area_km2"] = metrics.get("total_area_km2")
            row["changed_area_km2"] = metrics.get("changed_area_km2")
            row["report_available"] = bool(row.pop("report_path", None))
            row.pop("results", None)
        return {"count": len(rows[:limit]), "analyses": rows[:limit],
                "next_offset": offset + limit if len(rows) > limit else None}
    items = list_analysis_history()
    return {"count": len(items), "analyses": items}


@private.post("/api/analyze", status_code=202)
def create_analysis(request: Request, req: AnalyzeRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
    active_mode = config.DATA_MODE

    if not CLOUD and not req.force_refresh and config.CACHE_ENABLED:
        cache_key = compute_cache_key(req, active_mode)
        cached_id = lookup_cached_analysis_id(cache_key, active_mode)
        if cached_id:
            return {
                "analysis_id": cached_id,
                "status": "completed",
                "progress": 100,
                "stage": "Loaded from cache",
                "mode": active_mode,
                "cached": True,
            }

    analysis_id = uuid.uuid4().hex if CLOUD else uuid.uuid4().hex[:12]

    owner = request.state.owner
    owner_key = owner or "local"
    with _jobs_lock:
        if len(_active_jobs) >= MAX_CONCURRENT_ANALYSES:
            raise HTTPException(
                status_code=429,
                detail="Processing capacity exceeded; please retry shortly",
            )
        user_jobs = _active_jobs_by_owner.setdefault(owner_key, set())
        if len(user_jobs) >= MAX_CONCURRENT_PER_USER:
            raise HTTPException(
                status_code=429,
                detail="You already have the maximum number of analyses running. Please wait for one to finish.",
            )
        _active_jobs.add(analysis_id)
        user_jobs.add(analysis_id)
    try:
        analysis_dir = DATA_DIR / analysis_id
        analysis_dir.mkdir(parents=True, exist_ok=True)
        (analysis_dir / "request.json").write_text(req.model_dump_json(indent=2), encoding="utf-8")

        initial_status = {
            "analysis_id": analysis_id,
            "status": "processing",
            "stage": "Queued",
            "progress": 0,
            "mode": active_mode,
        }
        write_status(analysis_dir, initial_status)
        if CLOUD:
            CLOUD.create(owner, analysis_id, req.model_dump(mode="json"), active_mode)
    except Exception:
        with _jobs_lock:
            _active_jobs.discard(analysis_id)
        raise
    background_tasks.add_task(_background_runner, analysis_id, req, active_mode, owner)
    return initial_status


@private.get("/api/status/{analysis_id}")
def get_status(request: Request, analysis_id: str) -> dict[str, Any]:
    if CLOUD:
        row = request.state.row
        state = row["status"]
        if state == "processing":
            with _jobs_lock:
                active = analysis_id in _active_jobs
            local_dir = DATA_DIR / analysis_id
            status_path = local_dir / "status.json"
            local = _load_status(local_dir) if status_path.exists() else None
            if not active:
                # During a rolling deploy, the previous worker can still be saving
                # a job. Allow the frontend's 12-minute polling window to elapse.
                created = datetime.fromisoformat(row["created_at"].replace("Z", "+00:00"))
                if not local and datetime.now(timezone.utc) - created < timedelta(minutes=12):
                    return {"analysis_id": analysis_id, "mode": row["mode"], "status": "processing",
                            "stage": "Waiting for analysis results", "progress": 0, "error": None}
                row = CLOUD.find(request.state.owner, analysis_id)
                if row["status"] != "processing":
                    state = row["status"]
                elif local and local.get("status") == "completed":
                    try:
                        save_snapshot(request.state.owner, analysis_id)
                    except Exception:
                        logger.error("Could not recover completed analysis %s", analysis_id)
                        CLOUD.failed(request.state.owner, analysis_id, _public_failure("snapshot_failed"))
                elif local and local.get("status") == "failed":
                    CLOUD.failed(request.state.owner, analysis_id, _public_failure(local.get("error_code")))
                else:
                    CLOUD.failed(request.state.owner, analysis_id)
                    if local_dir.exists():
                        write_status(local_dir, {
                            "analysis_id": analysis_id,
                            "status": "failed",
                            "mode": row["mode"],
                            "progress": 100,
                            "stage": "Failed",
                            "error": "The interrupted analysis can be retried.",
                        })
                if state == "processing":
                    row = CLOUD.find(request.state.owner, analysis_id)
                    state = row["status"]
        if state == "processing" and (DATA_DIR / analysis_id / "status.json").exists():
            local = _load_status(DATA_DIR / analysis_id)
            if local["status"] == "processing":
                return local
            if local["status"] == "failed":
                return {**local, "error": _public_failure(local.get("error_code"))}
        return {"analysis_id": analysis_id, "mode": row["mode"], "status": state,
                "progress": 98 if state == "processing" else 100,
                "stage": "Saving analysis" if state == "processing" else state.title(),
                "error": row.get("error_message")}
    analysis_dir = _validate_analysis_id(analysis_id)
    return _load_status(analysis_dir)


@private.get("/api/results/{analysis_id}")
def get_results(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    results_file = analysis_dir / "results.json"
    if not results_file.exists():
        raise HTTPException(status_code=404, detail="Analysis results not found")
    result = json.loads(results_file.read_text(encoding="utf-8"))
    if CLOUD:
        result["geometry"] = json.loads((analysis_dir / "request.json").read_text(encoding="utf-8")).get("geometry")
    return result


@private.get("/api/metadata/{analysis_id}")
def get_metadata(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    meta_file = analysis_dir / "metadata.json"
    if not meta_file.exists():
        raise HTTPException(status_code=404, detail="Metadata not found")
    return json.loads(meta_file.read_text(encoding="utf-8"))


@private.get("/api/limitations/{analysis_id}")
def get_limitations(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    return {
        "analysis_id": analysis_id,
        "mode": results["mode"],
        "limitations": results.get("dataset_limitations", []),
    }


@private.get("/api/layers/{analysis_id}")
def get_layers(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    layers_file = analysis_dir / "layers.json"
    if not layers_file.exists():
        raise HTTPException(status_code=404, detail="Analysis layers not found")
    return json.loads(layers_file.read_text(encoding="utf-8"))


@private.get("/api/pixel/{analysis_id}")
def get_pixel(
    analysis_id: str,
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
) -> dict[str, Any]:
    _require_completed(analysis_id)
    try:
        return inspect_pixel(analysis_id, lat=lat, lon=lon)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@private.get("/api/hotspots/{analysis_id}")
def get_hotspots(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    hotspots_file = analysis_dir / "hotspots.json"
    if not hotspots_file.exists():
        raise HTTPException(status_code=404, detail="Hotspots not found")
    return json.loads(hotspots_file.read_text(encoding="utf-8"))


@private.get("/api/validation/{analysis_id}")
def get_validation(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _validate_analysis_id(analysis_id)
    meta_file = analysis_dir / "metadata.json"
    data_quality = None
    if meta_file.exists():
        try:
            data_quality = json.loads(meta_file.read_text(encoding="utf-8")).get("data_quality")
        except Exception:
            data_quality = None
    validation_file = analysis_dir / "validation.json"
    if validation_file.exists():
        payload = json.loads(validation_file.read_text(encoding="utf-8"))
        if data_quality is not None:
            payload.setdefault("data_quality", data_quality)
        return payload
    st = _load_status(analysis_dir)
    return {
        "analysis_id": analysis_id,
        "status": "pending",
        "validation_status": "pending",
        "mode": st.get("mode", config.DATA_MODE),
        "data_quality": data_quality,
        "message": "Validation has not been performed for this analysis.",
    }


@private.get("/api/validation/{analysis_id}/template")
def get_validation_template(analysis_id: str) -> FileResponse:
    analysis_dir = _require_completed(analysis_id)
    labels_path = analysis_dir / "labels.csv"
    if not labels_path.exists():
        raise HTTPException(status_code=404, detail="Reference template CSV not found")
    return FileResponse(
        path=str(labels_path),
        media_type="text/csv",
        filename=f"terralens-labels-{analysis_id}.csv",
    )


@private.get("/api/validation/{analysis_id}/samples")
def get_validation_samples(analysis_id: str) -> dict[str, Any]:
    _require_completed(analysis_id)
    return load_blind_samples(analysis_id)


@private.post("/api/validation/{analysis_id}/submit")
async def submit_validation_reviews(request: Request, analysis_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    reviews = payload.get("reviews")
    if not isinstance(reviews, list) or len(reviews) == 0:
        raise HTTPException(status_code=422, detail="reviews must be a non-empty list")
    st = _load_status(analysis_dir)
    try:
        result = submit_reviewed_labels(analysis_id, reviews, mode=st.get("mode", config.DATA_MODE))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    res_file = analysis_dir / "results.json"
    if res_file.exists():
        res_data = json.loads(res_file.read_text(encoding="utf-8"))
        res_data["validation_status"] = result["validation_status"]
        res_file.write_text(json.dumps(res_data, indent=2), encoding="utf-8")
    if CLOUD:
        from starlette.concurrency import run_in_threadpool
        await run_in_threadpool(save_snapshot, request.state.owner, analysis_id)
    return result


@private.post("/api/validation/{analysis_id}/import")
async def import_validation_labels(request: Request, analysis_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="Uploaded CSV exceeds 5 MB limit")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=422, detail="Uploaded file must be UTF-8 encoded CSV") from exc

    st = _load_status(analysis_dir)
    try:
        result = evaluate_reference_csv(analysis_id, text, mode=st.get("mode", config.DATA_MODE))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    # Reflect updated validation_status in results.json
    res_file = analysis_dir / "results.json"
    if res_file.exists():
        res_data = json.loads(res_file.read_text(encoding="utf-8"))
        res_data["validation_status"] = result["validation_status"]
        res_file.write_text(json.dumps(res_data, indent=2), encoding="utf-8")
    if CLOUD:
        from starlette.concurrency import run_in_threadpool
        (analysis_dir / "reference.csv").write_bytes(raw)
        await run_in_threadpool(save_snapshot, request.state.owner, analysis_id)
    return result


@private.get("/api/validation/{analysis_id}/sheet")
def get_validation_sheet(analysis_id: str) -> FileResponse:
    _require_completed(analysis_id)
    pdf_path = build_blind_review_pdf(analysis_id)
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"terralens-blind-review-{analysis_id}.pdf",
    )


@private.post("/api/boundary/{analysis_id}")
def check_custom_boundary(analysis_id: str, req: BoundaryRequest) -> dict[str, Any]:
    _require_completed(analysis_id)
    return analyze_boundary_intersection(analysis_id, req.name, req.geometry)


@private.get("/api/timeline/{analysis_id}")
def get_timeline(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    tl_file = analysis_dir / "timeline.json"
    if tl_file.exists():
        return json.loads(tl_file.read_text(encoding="utf-8"))
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    return {
        "analysis_id": analysis_id,
        "mode": results["mode"],
        "status": "not_generated",
        "available_years": [results["start_year"], results["end_year"]],
        "message": "Call POST /api/timeline/{id} to compute yearly snapshots.",
        "series": [],
    }


@private.post("/api/timeline/{analysis_id}")
def generate_timeline(request: Request, analysis_id: str, req: TimelineRequest) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    years = req.years or [results["start_year"], results["end_year"]]
    series = []
    for y in years:
        if y == results["start_year"]:
            dist = results["land_cover_before"]
            label = "before"
        elif y == results["end_year"]:
            dist = results["land_cover_after"]
            label = "after"
        else:
            # Never fabricate artificial intermediate years
            series.append({"year": y, "available": False, "reason": "On-demand snapshot not yet cached for this year."})
            continue
        series.append({
            "year": y,
            "available": True,
            "snapshot": label,
            "vegetation_km2": round(
                sum(dist.get(c, {}).get("area_km2", 0.0) for c in ("trees", "grass", "flooded_vegetation", "shrub_and_scrub")),
                4,
            ),
            "built_km2": round(dist.get("built", {}).get("area_km2", 0.0), 4),
            "water_km2": round(dist.get("water", {}).get("area_km2", 0.0), 4),
            "crops_km2": round(dist.get("crops", {}).get("area_km2", 0.0), 4),
            "land_cover_distribution": dist,
        })
    payload = {
        "analysis_id": analysis_id,
        "mode": results["mode"],
        "status": "completed",
        "series": series,
    }
    (analysis_dir / "timeline.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    if CLOUD:
        save_snapshot(request.state.owner, analysis_id)
    return payload


@private.post("/api/chat")
def post_chat(request: Request, req: ChatRequest) -> dict[str, Any]:
    if CLOUD:
        owned(request, req.analysis_id)
    _require_completed(req.analysis_id)
    return ai_service.answer_question(req.analysis_id, req.message)


@private.get("/api/report/{analysis_id}")
def get_report(request: Request, analysis_id: str, rebuild: bool = Query(default=False)) -> Response:
    if CLOUD:
        return download(request, "report", "application/pdf", "pdf")
    _require_completed(analysis_id)
    pdf_path = build_analysis_pdf(analysis_id, force_rebuild=rebuild)
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"terralens-report-{analysis_id}.pdf",
    )


@private.get("/api/export/{analysis_id}/csv")
def export_csv(analysis_id: str) -> Response:
    _require_completed(analysis_id)
    csv_text = export_metrics_csv(analysis_id)
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="terralens-metrics-{analysis_id}.csv"'},
    )


@private.get("/api/export/{analysis_id}/json")
def export_json(analysis_id: str) -> JSONResponse:
    analysis_dir = _require_completed(analysis_id)
    return JSONResponse(content=json.loads((analysis_dir / "results.json").read_text(encoding="utf-8")))


@private.get("/outputs/{analysis_id}/{filename}")
def get_output_file(analysis_id: str, filename: str) -> FileResponse:
    analysis_dir = _validate_analysis_id(analysis_id)
    if filename not in APPROVED_OUTPUT_FILES:
        raise HTTPException(status_code=404, detail="Requested output file is not approved or not found")
    file_path = (analysis_dir / filename).resolve()
    if not file_path.is_relative_to(analysis_dir.resolve()) or not file_path.exists():
        raise HTTPException(status_code=404, detail="Output file not found")
    return FileResponse(path=str(file_path), media_type="image/png", filename=filename)


app.include_router(private)
