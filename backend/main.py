"""FastAPI entrypoint for the TerraLens AI backend."""

from __future__ import annotations

import json
import logging
import re
import threading
import uuid
from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from analysis import (
    generate_local_chat_reply,
    inspect_pixel,
    run_simulated_analysis,
    write_status,
)
from config import (
    ALLOWED_ORIGINS,
    APPROVED_OUTPUT_FILES,
    DATA_DIR,
    DATA_MODE,
    MAX_AREA_KM2,
    MAX_CONCURRENT_ANALYSES,
    MAX_RADIUS_KM,
    MAX_YEAR,
    MIN_RADIUS_KM,
    MIN_YEAR,
    SUGGESTED_REGIONS,
    SUPPORTED_YEARS,
)
from models import AnalyzeRequest, ChatRequest
from report import build_analysis_pdf

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("terralens.api")

SAFE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")

_jobs_lock = threading.Lock()
_active_jobs: set[str] = set()

app = FastAPI(
    title="TerraLens AI",
    description="Satellite Image-Based Land Transformation Detection and Environmental Impact Analysis API",
    version="0.1.0",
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


def _background_runner(analysis_id: str, req: AnalyzeRequest) -> None:
    try:
        logger.info("Starting simulated analysis %s for %s", analysis_id, req.location)
        run_simulated_analysis(analysis_id, req)
        logger.info("Completed simulated analysis %s", analysis_id)
    finally:
        with _jobs_lock:
            _active_jobs.discard(analysis_id)


@app.get("/api/health")
def get_health() -> dict[str, Any]:
    with _jobs_lock:
        active_count = len(_active_jobs)
    return {
        "status": "ok",
        "service": "TerraLens AI",
        "mode": DATA_MODE,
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
    }


@app.get("/api/regions")
def get_regions() -> dict[str, Any]:
    return {"regions": SUGGESTED_REGIONS}


@app.get("/api/dates")
def get_dates() -> dict[str, Any]:
    return {
        "years": SUPPORTED_YEARS,
        "min_year": MIN_YEAR,
        "max_year": MAX_YEAR,
    }


@app.post("/api/analyze", status_code=202)
def create_analysis(req: AnalyzeRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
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
        "stage": "queued",
        "progress": 0,
        "mode": DATA_MODE,
    }
    write_status(analysis_dir, initial_status)
    background_tasks.add_task(_background_runner, analysis_id, req)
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
    return {
        "analysis_id": analysis_id,
        "status": "pending",
        "mode": DATA_MODE,
        "message": "Validation has not been performed for this analysis.",
    }


@app.post("/api/chat")
def post_chat(req: ChatRequest) -> dict[str, Any]:
    _require_completed(req.analysis_id)
    return generate_local_chat_reply(req.analysis_id, req.message)


@app.get("/api/report/{analysis_id}")
def get_report(analysis_id: str) -> FileResponse:
    _require_completed(analysis_id)
    pdf_path = build_analysis_pdf(analysis_id)
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"terralens-report-{analysis_id}.pdf",
    )


@app.get("/outputs/{analysis_id}/{filename}")
def get_output_file(analysis_id: str, filename: str) -> FileResponse:
    analysis_dir = _validate_analysis_id(analysis_id)
    if filename not in APPROVED_OUTPUT_FILES:
        raise HTTPException(status_code=404, detail="Requested output file is not approved or not found")
    file_path = (analysis_dir / filename).resolve()
    if not file_path.is_relative_to(analysis_dir.resolve()) or not file_path.exists():
        raise HTTPException(status_code=404, detail="Output file not found")
    return FileResponse(path=str(file_path), media_type="image/png", filename=filename)

