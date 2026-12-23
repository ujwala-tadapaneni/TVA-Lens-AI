"""FastAPI entrypoint for the TerraLens AI backend."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
import time
import uuid
import httpx
from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, FastAPI, File, HTTPException, Path as ApiPath, Query, UploadFile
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
from models import AnalyzeRequest, BoundaryRequest, ChatRequest, TimelineRequest
from report import build_analysis_pdf
from services import ai_service, earth_engine_service as ee_service
from services.validation_service import build_blind_review_pdf, evaluate_reference_csv

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("terralens.api")

SAFE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")

_jobs_lock = threading.Lock()
_active_jobs: set[str] = set()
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
    allow_methods=["GET", "POST", "OPTIONS"],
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
    return json.loads(status_file.read_text(encoding="utf-8"))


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


def _background_runner(analysis_id: str, req: AnalyzeRequest, mode: str) -> None:
    try:
        logger.info("Starting %s analysis %s for %s", mode, analysis_id, req.location)
        run_analysis(analysis_id, req, mode=mode)
        logger.info("Finished %s analysis %s", mode, analysis_id)
    finally:
        with _jobs_lock:
            _active_jobs.discard(analysis_id)


@app.get("/api/health")
def get_health() -> dict[str, Any]:
    with _jobs_lock:
        active_count = len(_active_jobs)
    ee_status = ee_service.get_earth_engine_status()
    return {
        "status": "ok",
        "service": config.APP_NAME,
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


@app.get("/api/history")
def get_history() -> dict[str, Any]:
    items = list_analysis_history()
    return {"count": len(items), "analyses": items}


@app.post("/api/analyze", status_code=202)
def create_analysis(req: AnalyzeRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
    active_mode = config.DATA_MODE

    if not req.force_refresh and config.CACHE_ENABLED:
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

    analysis_id = uuid.uuid4().hex[:12]

    with _jobs_lock:
        if len(_active_jobs) >= MAX_CONCURRENT_ANALYSES:
            raise HTTPException(
                status_code=429,
                detail="Processing capacity exceeded; please retry shortly",
            )
        _active_jobs.add(analysis_id)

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
    background_tasks.add_task(_background_runner, analysis_id, req, active_mode)
    return initial_status


@app.get("/api/status/{analysis_id}")
def get_status(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _validate_analysis_id(analysis_id)
    return _load_status(analysis_dir)


@app.get("/api/results/{analysis_id}")
def get_results(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    results_file = analysis_dir / "results.json"
    if not results_file.exists():
        raise HTTPException(status_code=404, detail="Analysis results not found")
    return json.loads(results_file.read_text(encoding="utf-8"))


@app.get("/api/metadata/{analysis_id}")
def get_metadata(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    meta_file = analysis_dir / "metadata.json"
    if not meta_file.exists():
        raise HTTPException(status_code=404, detail="Metadata not found")
    return json.loads(meta_file.read_text(encoding="utf-8"))


@app.get("/api/limitations/{analysis_id}")
def get_limitations(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    return {
        "analysis_id": analysis_id,
        "mode": results["mode"],
        "limitations": results.get("dataset_limitations", []),
    }


@app.get("/api/layers/{analysis_id}")
def get_layers(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    layers_file = analysis_dir / "layers.json"
    if not layers_file.exists():
        raise HTTPException(status_code=404, detail="Analysis layers not found")
    return json.loads(layers_file.read_text(encoding="utf-8"))


@app.get("/api/pixel/{analysis_id}")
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


@app.get("/api/hotspots/{analysis_id}")
def get_hotspots(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    hotspots_file = analysis_dir / "hotspots.json"
    if not hotspots_file.exists():
        raise HTTPException(status_code=404, detail="Hotspots not found")
    return json.loads(hotspots_file.read_text(encoding="utf-8"))


@app.get("/api/validation/{analysis_id}")
def get_validation(analysis_id: str) -> dict[str, Any]:
    analysis_dir = _validate_analysis_id(analysis_id)
    validation_file = analysis_dir / "validation.json"
    if validation_file.exists():
        return json.loads(validation_file.read_text(encoding="utf-8"))
    st = _load_status(analysis_dir)
    return {
        "analysis_id": analysis_id,
        "status": "pending",
        "validation_status": "pending",
        "mode": st.get("mode", config.DATA_MODE),
        "message": "Validation has not been performed for this analysis.",
    }


@app.post("/api/validation/{analysis_id}/import")
async def import_validation_labels(analysis_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    analysis_dir = _require_completed(analysis_id)
    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="Uploaded CSV exceeds 5 MB limit")
    try:
        text = raw.decode("utf-8")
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
    return result


@app.get("/api/validation/{analysis_id}/sheet")
def get_validation_sheet(analysis_id: str) -> FileResponse:
    _require_completed(analysis_id)
    pdf_path = build_blind_review_pdf(analysis_id)
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"terralens-blind-review-{analysis_id}.pdf",
    )


@app.post("/api/boundary/{analysis_id}")
def check_custom_boundary(analysis_id: str, req: BoundaryRequest) -> dict[str, Any]:
    _require_completed(analysis_id)
    return analyze_boundary_intersection(analysis_id, req.name, req.geometry)


@app.get("/api/timeline/{analysis_id}")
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


@app.post("/api/timeline/{analysis_id}")
def generate_timeline(analysis_id: str, req: TimelineRequest) -> dict[str, Any]:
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
    return payload


@app.post("/api/chat")
def post_chat(req: ChatRequest) -> dict[str, Any]:
    _require_completed(req.analysis_id)
    return ai_service.answer_question(req.analysis_id, req.message)


@app.get("/api/report/{analysis_id}")
def get_report(analysis_id: str) -> FileResponse:
    _require_completed(analysis_id)
    pdf_path = build_analysis_pdf(analysis_id)
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"terralens-report-{analysis_id}.pdf",
    )


@app.get("/api/export/{analysis_id}/csv")
def export_csv(analysis_id: str) -> Response:
    _require_completed(analysis_id)
    csv_text = export_metrics_csv(analysis_id)
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="terralens-metrics-{analysis_id}.csv"'},
    )


@app.get("/api/export/{analysis_id}/json")
def export_json(analysis_id: str) -> JSONResponse:
    analysis_dir = _require_completed(analysis_id)
    return JSONResponse(content=json.loads((analysis_dir / "results.json").read_text(encoding="utf-8")))


@app.get("/outputs/{analysis_id}/{filename}")
def get_output_file(analysis_id: str, filename: str) -> FileResponse:
    analysis_dir = _validate_analysis_id(analysis_id)
    if filename not in APPROVED_OUTPUT_FILES:
        raise HTTPException(status_code=404, detail="Requested output file is not approved or not found")
    file_path = (analysis_dir / filename).resolve()
    if not file_path.is_relative_to(analysis_dir.resolve()) or not file_path.exists():
        raise HTTPException(status_code=404, detail="Output file not found")
    return FileResponse(path=str(file_path), media_type="image/png", filename=filename)
