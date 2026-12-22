# TerraLens AI — Backend

Backend API and simulated satellite change-detection engine for **TerraLens AI** (IGNITE 2026).

## Architecture

- `main.py` — FastAPI application (`TerraLens AI`), CORS middleware, background task runner, concurrency guard, and REST endpoints.
- `config.py` — Environment configuration (`python-dotenv`), geographical limits, layer definitions, and suggested regions.
- `models.py` — Pydantic request schemas and GeoJSON Polygon validation.
- `analysis.py` — Simulated satellite grid generator, pixel-level change detection, deduplicated area statistics, hotspot ranking, transparent PNG overlays, and local deterministic Q&A.
- `report.py` — ReportLab PDF report generator.
- `test_api.py` — Automated `unittest` suite.
- `smoke.py` — Live HTTP end-to-end smoke test script.
- `API_CONTRACT.md` — Frontend integration contract.

## Folder Structure

```text
backend/
├── venv/               # Local Python 3.12 virtual environment (gitignored)
├── data/               # Persisted analysis outputs per analysis_id (gitignored)
├── abc.py              # Earth Engine connection test script (preserved)
├── analysis.py
├── config.py
├── main.py
├── models.py
├── report.py
├── smoke.py
├── test_api.py
├── requirements.txt
├── .env.example
├── .env                # Local environment config (gitignored)
├── API_CONTRACT.md
└── README.md
```

## Prerequisites & Setup (Windows PowerShell)

- **Python:** 3.12 (`backend\venv\Scripts\python.exe`)

If PowerShell script execution policy blocks `Activate.ps1`, invoke the virtual environment interpreter directly:

```powershell
cd backend
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Environment Variables

Copy `.env.example` to `.env` if not already present:

```powershell
Copy-Item .env.example .env
```

Default Mission 01 configuration (`DATA_MODE=simulated`):

```env
DATA_MODE=simulated
EE_PROJECT=
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
GEMINI_API_KEY=
GEMINI_MODEL=
```

## Running the Server

```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

- **Swagger UI:** http://127.0.0.1:8000/docs
- **ReDoc:** http://127.0.0.1:8000/redoc
- **Health Check:** http://127.0.0.1:8000/api/health

## Running Automated Tests

```powershell
cd backend
.\venv\Scripts\python.exe -m unittest discover -s . -p "test_*.py" -v
```

## Google Earth Engine Setup (Mission 02)

See [EARTH_ENGINE_SETUP.md](EARTH_ENGINE_SETUP.md) for full configuration, authentication, and verification steps.

Quick commands:

```powershell
cd backend
.\venv\Scripts\python.exe scripts/authenticate_earth_engine.py
.\venv\Scripts\python.exe scripts/verify_earth_engine.py
```

## Running the Live Smoke Test

With the server running on `127.0.0.1:8000`:

```powershell
cd backend
.\venv\Scripts\python.exe smoke.py
```

## Simulated Analysis Mode

In `simulated` mode, `analysis.py` generates deterministic synthetic land-cover grids (`128x128`), synthetic before/after imagery, transparent `RGBA` change overlays, spectral indices (`NDVI`, `NDWI`, `NDBI`), deduplicated area metrics, ranked hotspots, and PDF reports without requiring Earth Engine or Gemini credentials. All responses include `"mode": "simulated"`.

## Connecting Two Laptops (Frontend + Backend)

1. **Same machine:** Frontend uses `http://127.0.0.1:8000` (already allowed in `ALLOWED_ORIGINS`).
2. **Two laptops on the same Wi-Fi/LAN:**
   - Start backend bound to `0.0.0.0`:
     ```powershell
     .\venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000
     ```
   - Add the frontend laptop's URL (e.g. `http://192.168.1.25:3000`) to `ALLOWED_ORIGINS` in `backend/.env`.
   - Point the frontend's API base URL to `http://<BACKEND_LAN_IP>:8000`.

## Troubleshooting

- **ExecutionPolicy error on `Activate.ps1`:** Always use `.\venv\Scripts\python.exe -m ...` directly.
- **`429 Too Many Requests`:** Maximum 4 concurrent analyses are permitted; wait for an active job to finish.
- **Port 8000 already in use:** Stop the existing Uvicorn process or pass `--port 8001`.

## Known Limitations

- Mission 01 runs in `simulated` mode only; live Google Earth Engine and Gemini integrations are deferred to later missions.
- Single-worker Uvicorn process is used for local development.

