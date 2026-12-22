# TerraLens AI — Google Earth Engine Setup Guide

This guide covers configuring, authenticating, and verifying Google Earth Engine (GEE) access for the **TerraLens AI** backend on Windows 11 (PowerShell).

## Official References

- Authentication guide: https://developers.google.com/earth-engine/guides/auth
- Project & access setup: https://developers.google.com/earth-engine/guides/access
- Sentinel-2 SR Harmonized: https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED
- Dynamic World V1: https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1

---

## 1. Google Cloud Project Prerequisites

1. Create or select a Google Cloud project (e.g. `tva-lens-ai`).
2. Enable the **Earth Engine API** in Google Cloud Console.
3. Register the project for Earth Engine at https://code.earthengine.google.com/register.
4. Ensure your signed-in Google account has Earth Engine permissions on that project.

## 2. Install Earth Engine Dependencies

Using the existing virtual environment directly (no `Activate.ps1` required):

```powershell
cd backend
.\venv\Scripts\python.exe -m pip install -r requirements-earthengine.txt
.\venv\Scripts\python.exe -m pip check
```

## 3. Environment Variables (`backend/.env`)

```env
DATA_MODE=simulated
EE_PROJECT=tva-lens-ai
EE_ENABLED=true
EE_TIMEOUT_SECONDS=60
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
GEMINI_API_KEY=
GEMINI_MODEL=
```

- `DATA_MODE`: `simulated` (default for frontend development) or `earthengine`.
- `EE_PROJECT`: Registered Google Cloud project ID (never hardcoded).
- `EE_ENABLED`: Boolean (`true`/`false`) enabling Earth Engine diagnostics and access.
- `EE_TIMEOUT_SECONDS`: Positive integer request timeout.

## 4. Authentication & Initialization

Run the dedicated local authentication utility (never runs automatically during FastAPI startup):

```powershell
cd backend
.\venv\Scripts\python.exe scripts/authenticate_earth_engine.py
```

To force browser re-authentication when credentials expire:

```powershell
.\venv\Scripts\python.exe scripts/authenticate_earth_engine.py --reauth
```

The utility checks existing authorization via `ee.Initialize(project=EE_PROJECT)` first, launches `ee.Authenticate(auth_mode="localhost")` only when needed, and verifies connectivity with `ee.Number(42).getInfo() == 42`.

## 5. Run Standalone Verification

```powershell
cd backend
.\venv\Scripts\python.exe scripts/verify_earth_engine.py
```

Sanitized results (no tokens or credentials) are saved to `backend/data/diagnostics/earth_engine_check.json` (gitignored).

## 6. Supported Dataset Identifiers

- **Sentinel-2 Surface Reflectance Harmonized:** `COPERNICUS/S2_SR_HARMONIZED`
  - Required bands: `B2`, `B3`, `B4`, `B8`, `B11`, `SCL`
- **Dynamic World V1:** `GOOGLE/DYNAMICWORLD/V1`
  - Probability bands: `water`, `trees`, `grass`, `flooded_vegetation`, `crops`, `shrub_and_scrub`, `built`, `bare`, `snow_and_ice`
  - Label band: `label`
  - *Note:* Dynamic World provides model-predicted probabilities, not independently labelled ground-truth reference data.

## 7. Diagnostic API Endpoints

- `GET /api/earth-engine/status` — Fast cached connection state (no credentials exposed).
- `GET /api/earth-engine/datasets` — Cached Sentinel-2 and Dynamic World verification metadata.
- `POST /api/earth-engine/test` — Cooldown-protected live diagnostic test over the fixed Madhurawada region (`lon=83.35, lat=17.82, radius=1km`).
- `GET /api/health` — Remains fast and includes backward-compatible `earth_engine` status fields.

## 8. Switching Data Modes

Run temporarily in PowerShell without permanently editing `.env`:

```powershell
$env:DATA_MODE="earthengine"
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

## 9. Credential Safety

- Never commit `backend/.env` or OAuth token files to Git.
- Never paste access tokens, refresh tokens, or passwords into chat or logs.
- Do not create service account private keys for local development.

