# TVA Lens AI — Project Guide

This guide describes the application from its current source code and dependency manifests. It is written for project teammates and for explaining the system during a demo or judging.

> **Important:** The project supports both `earthengine` and `simulated` data modes. Simulated results are for development/demo use and are not observations from satellites. At the time this guide was prepared, `GET /api/health` reported `mode: earthengine` and Earth Engine as connected. That can change with the local environment and credentials.

## 1. What the project does

TVA Lens AI compares land-cover observations from two time periods over a selected place. It helps a person see where land cover may have changed, inspect map layers and pixels, explore summary statistics, and download a report.

It is a **change-screening and decision-support tool**. A detected change is not proof of illegal construction, a legal violation, or the exact cause of a change. Those conclusions require other evidence and, often, field verification.

## 2. Technology stack

| Area | Technologies found in the project | What they do here |
|---|---|---|
| Web application | Next.js 16 App Router, React 19, TypeScript | Pages, interactive screens, reusable UI, and client-side behavior |
| Styling and UI | Tailwind CSS 4, Base UI, local UI components, Lucide React | Layout, controls, icons, dialogs, and visual styling |
| Browser state and requests | Zustand 5, Axios | Holds analysis/map state and calls the backend API |
| Maps and drawing | MapLibre GL JS, Turf.js, Terra Draw | Displays the map, measures and draws areas of interest, and handles map interactions |
| Charts and animation | Recharts, Framer Motion | Dashboard charts and interface transitions |
| Other frontend utilities | `class-variance-authority`, `cn`, `react-markdown`, shadcn tooling | Component variants, class helpers, Markdown rendering, and UI scaffolding |
| Frontend development tools | TypeScript, ESLint, Next.js Turbopack | Type checking, linting, and development/build tooling |
| Backend API | Python 3.12, FastAPI, Uvicorn, Pydantic 2 | Validates requests, serves the REST API, and runs analysis jobs |
| Scientific/image processing | NumPy, Pillow (PIL) | Works with pixel arrays and creates PNG maps and overlays |
| Satellite data | Google Earth Engine Python API, Google Auth | Reads Sentinel-2 and Dynamic World data when live Earth Engine mode is enabled |
| Reports, configuration, and network calls | ReportLab, HTTPX, `python-dotenv`, `python-multipart` | Creates PDFs, reads local environment configuration, handles uploads, and makes backend HTTP requests |
| AI assistant | Optional Google GenAI SDK | Uses Gemini when configured; otherwise uses a local, statistics-based answer path |
| Persistence | JSON, PNG, NPZ, CSV files in `backend/data/` | Stores requests, status, results, pixel arrays, layers, validation data, and reports locally |

The main workflow does not require a relational database. The dependency manifests also list optional cloud-storage and geospatial packages; their presence in a requirements file does not mean they are required for the standard local analysis flow.

The optional Python requirements currently list `google-genai`, `boto3`, `supabase`, `rasterio`, `geopandas`, `shapely`, `scipy`, `scikit-learn`, `opencv-python-headless`, and `pandas`. Treat these as optional dependencies, not proof that every listed package is active in the standard analysis path.

### Main data sources

- **Sentinel-2 Level-2A surface reflectance** (`COPERNICUS/S2_SR_HARMONIZED`): optical satellite measurements used for imagery and spectral indices.
- **Dynamic World V1** (`GOOGLE/DYNAMICWORLD/V1`): an external, pretrained land-cover dataset with probability bands for nine classes.
- **Esri World Imagery**: the default visual basemap in the GIS map. It is separate from the imagery used to calculate an analysis.
- **OpenStreetMap Nominatim**: used by the backend location-search/geocoding endpoint.

## 3. Project map: where the pieces live

### Frontend

- [`frontend/src/app/`](frontend/src/app/) — route pages: GIS analysis, comparison, dashboard, validation, reports, and landing page.
- [`frontend/src/components/analysis/`](frontend/src/components/analysis/) — analysis controls, map workspace panels, timeline, analytics panel, and before/after comparison.
- [`frontend/src/components/map/GisMap.tsx`](frontend/src/components/map/GisMap.tsx) — MapLibre map, drawing tools, basemap, overlays, hotspots, and pixel inspection interactions.
- [`frontend/src/components/dashboard/DashboardView.tsx`](frontend/src/components/dashboard/DashboardView.tsx) — analysis charts and statistics.
- [`frontend/src/components/validation/ValidationView.tsx`](frontend/src/components/validation/ValidationView.tsx) — validation status and reference-label workflow.
- [`frontend/src/components/reports/ReportsView.tsx`](frontend/src/components/reports/ReportsView.tsx) — report and export experience.
- [`frontend/src/lib/api.ts`](frontend/src/lib/api.ts) — HTTP client, backend response mapping, polling, and API helpers.
- [`frontend/src/hooks/useAnalysisRunner.ts`](frontend/src/hooks/useAnalysisRunner.ts) — starts an analysis and connects progress updates to the UI.
- [`frontend/src/hooks/useAnalysisRestore.ts`](frontend/src/hooks/useAnalysisRestore.ts) — restores a saved analysis from the URL or browser storage.
- [`frontend/src/store/useTerraStore.ts`](frontend/src/store/useTerraStore.ts) — shared application state.
- [`frontend/package.json`](frontend/package.json) — frontend dependencies and commands.

### Backend

- [`backend/main.py`](backend/main.py) — FastAPI app, CORS, routes, background job scheduling, and file delivery.
- [`backend/models.py`](backend/models.py) — request models and validation for years, coordinates, radius, and GeoJSON polygons.
- [`backend/config.py`](backend/config.py) — data mode, limits, classes, paths, and environment configuration.
- [`backend/analysis.py`](backend/analysis.py) — common analysis orchestration, simulated-data path, metrics, output creation, and pixel inspection.
- [`backend/services/satellite_service.py`](backend/services/satellite_service.py) — aligned Earth Engine acquisition for Sentinel-2 and Dynamic World.
- [`backend/services/earth_engine_service.py`](backend/services/earth_engine_service.py) — Earth Engine initialization, diagnostics, and satellite tile support.
- [`backend/services/change_detection.py`](backend/services/change_detection.py) — transition classes, masks, area accounting, and image rendering.
- [`backend/services/spectral_indices.py`](backend/services/spectral_indices.py) — NDVI, NDWI, NDBI, MNDWI, and BSI calculations and renderers.
- [`backend/services/validation_service.py`](backend/services/validation_service.py) — reference-sample CSV, blind review sheet, and validation metrics.
- [`backend/services/ai_service.py`](backend/services/ai_service.py) — grounded Gemini integration and deterministic local answer fallback.
- [`backend/report.py`](backend/report.py) — PDF report generation.
- [`backend/test_api.py`](backend/test_api.py), [`backend/test_pipeline.py`](backend/test_pipeline.py), and [`backend/test_earth_engine.py`](backend/test_earth_engine.py) — backend test suites.
- [`backend/requirements.txt`](backend/requirements.txt), [`backend/requirements-earthengine.txt`](backend/requirements-earthengine.txt), and [`backend/requirements-optional.txt`](backend/requirements-optional.txt) — core, Earth Engine, and optional Python dependencies.

## 4. How it works — like explaining it to a kid

Imagine you have two picture books of the same neighborhood: one from an older date and one from a newer date.

1. **Pick the place and dates.** In the GIS workspace, choose a location, years, and radius, or draw a custom area on the map.
2. **Ask the server to compare them.** The browser sends the location, dates, and area to `POST /api/analyze`. The backend checks that the request is valid and gives it an analysis ID.
3. **Get the two sets of pictures.** In Earth Engine mode, the backend asks Google Earth Engine for Sentinel-2 and Dynamic World observations. In simulated mode, it makes clearly marked synthetic data instead. The live path does not silently turn into simulated data if Earth Engine fails.
4. **Make the pictures fair to compare.** The backend masks many cloudy or unusable Sentinel-2 pixels and puts the two periods onto a matching grid. It marks weakly supported pixels as uncertain rather than pretending every pixel is certain.
5. **Compare each little square.** The analysis checks the before/after land-cover classes, calculates supporting spectral indices, measures changed areas, builds a transition matrix, and ranks hotspots. Overlapping change categories are combined when calculating unique changed area so the same pixel is not counted twice.
6. **Save the answer.** The backend writes status, JSON results, pixel data, image layers, and other outputs under `backend/data/<analysis-id>/`.
7. **Show the answer in the app.** The browser checks the status every three seconds, then loads results, metadata, layers, and hotspots. The dashboard, map, comparison view, validation screen, and reports use the same analysis ID.
8. **Ask follow-up questions or make a report.** The assistant answers from the saved analysis. A PDF report and CSV/JSON exports are available for completed analyses.

The typical backend progress stages are **Acquiring imagery**, **Computing spectral indices**, **Detecting land transformations**, and **Completed**. Errors end the job as `failed` and are reported in its status rather than quietly substituting simulated results.

## 5. Main analysis details

- The supported year range and geographic constraints are defined in [`backend/config.py`](backend/config.py); the current source defines years **2019–2026**, a maximum area of **25 km²**, a default maximum radius of **2.5 km** (environment-configurable), and up to **4 concurrent analyses**.
- The default seasonal window is January 1 through April 1 (the end date is exclusive). Matching seasonal windows help reduce seasonal differences, such as vegetation cycles, from looking like land change.
- Sentinel-2 scene classification is used to mask no-data, defective, cloud-shadow, cloud, cirrus, and snow/ice classes.
- Dynamic World contributes class probabilities for water, trees, grass, flooded vegetation, crops, shrub/scrub, built, bare, and snow/ice.
- The pipeline uses a **128 × 128 analysis grid** for each request. This is the processing grid size; it should not be confused with a guarantee that every output pixel represents a native 10 m satellite pixel.
- Low class probability or too few observations can make a pixel uncertain. The code defaults to a minimum class probability of **0.50** and a minimum of **2 valid observations** for its uncertainty screen.
- Area summaries are reported in pixels, square metres, hectares, or square kilometres. The transition matrix records which class changed into which other class.
- Validation metrics such as accuracy, precision, recall, F1, and IoU require actual reference labels. Without those labels, validation stays pending; model confidence is not presented as measured accuracy.

## 6. Important API routes

| Route | Purpose |
|---|---|
| `GET /api/health` | Service, data mode, capacity, and Earth Engine status |
| `GET /api/regions`, `GET /api/dates`, `GET /api/geocode?q=...` | Location/date options and location search |
| `POST /api/analyze` | Start an analysis; returns an analysis ID and processing status |
| `GET /api/status/{analysis_id}` | Read progress, stage, completion, or failure |
| `GET /api/results/{analysis_id}` | Retrieve measured result data |
| `GET /api/layers/{analysis_id}`, `GET /api/metadata/{analysis_id}` | Retrieve image layer URLs and geospatial/acquisition metadata |
| `GET /api/hotspots/{analysis_id}`, `GET /api/pixel/{analysis_id}?lat=...&lon=...` | Inspect ranked changes or a selected map coordinate |
| `GET /api/validation/{analysis_id}` and `POST /api/validation/{analysis_id}/import` | Read validation status and import reference labels |
| `POST /api/chat` | Ask a question grounded in a completed analysis |
| `GET /api/report/{analysis_id}`, `/api/export/{analysis_id}/csv`, `/api/export/{analysis_id}/json` | Download report or data exports |
| `GET /api/satellite/tiles/{z}/{x}/{y}.png` | Earth Engine-served Sentinel-2 tile endpoint |

Interactive API documentation is available at `http://localhost:8000/docs` while the backend is running.

## 7. Running and testing locally (Windows)

### Start both parts

From the project root, run:

```powershell
.\start-terralens.bat
```

Then open `http://localhost:3000`. The backend health endpoint is `http://localhost:8000/api/health`.

### Start them separately

Backend:

```powershell
Set-Location backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Frontend, in a second terminal:

```powershell
Set-Location frontend
npm run dev
```

### Checks

```powershell
# Frontend
Set-Location frontend
npm run lint
npm run build

# Backend (in a separate terminal)
Set-Location backend
.\venv\Scripts\python.exe -m unittest discover -s . -p "test_*.py" -v
.\venv\Scripts\python.exe smoke.py
```

Earth Engine requires the optional Earth Engine dependencies, a configured Google Cloud project, and valid authentication. Follow [`backend/EARTH_ENGINE_SETUP.md`](backend/EARTH_ENGINE_SETUP.md); never put credentials in the frontend or commit them.

## 8. Judge questions and suggested answers

### What problem are you solving?

We help people screen an area for possible land-cover changes between two observation periods. The map and reports make the results easier to inspect; they do not replace field surveys or official records.

### What happens when I click Analyze?

The frontend validates the chosen inputs, sends them to the FastAPI backend, and receives an analysis ID. It polls the status endpoint every three seconds. When the job completes, it fetches the results and related map layers using that ID.

### Is this using real satellite imagery?

It depends on the selected backend mode. In `earthengine` mode, the backend requests real Sentinel-2 and Dynamic World observations from Google Earth Engine. In `simulated` mode, it uses synthetic data for testing or demos, and the result includes its mode. The health endpoint tells us which mode is active.

### Did you train your own satellite AI model?

No. Dynamic World is a pretrained external land-cover dataset. Our application combines its class probabilities with satellite reflectance, aligns observations, screens uncertainty, calculates transitions and area, ranks hotspots, and presents the outputs. We do not claim to have trained Dynamic World.

### How do you handle clouds and uncertain pixels?

The Earth Engine pipeline masks several unusable Sentinel-2 scene classes. It also checks class probability and observation counts. Pixels that do not meet the configured support thresholds can be marked uncertain instead of being forced into a confident class.

### How do you avoid counting changed land twice?

Some change labels overlap. For example, a pixel can be both vegetation loss and urban expansion. The backend reports those categories separately but forms a union of changed pixels for the unique changed-area total.

### How do you know the results are accurate?

We do not treat model probability as ground truth. Accuracy metrics remain pending until reference labels are supplied and evaluated. The project includes a sample-label and blind-review workflow to support that evaluation.

### Can the system prove that a building is illegal?

No. It can flag observed land-cover change for investigation. Determining legality requires zoning rules, permits, dates, and authoritative records that satellite imagery alone does not provide.

### What does the AI assistant do if Gemini is unavailable?

When Gemini credentials and a model are configured, the backend can use Gemini with analysis context. Otherwise, or if that call fails, it uses a deterministic local statistics-based answer path. The response identifies the engine and analysis mode.

### Where are results stored?

The current core workflow stores an analysis in the backend's local `data` directory, organized by analysis ID. It writes JSON metadata/results, image layers, and compressed pixel arrays. The main flow does not require a database.

### What if Earth Engine is unavailable?

An Earth Engine analysis should report a failed status and an actionable error; it must not be described as a real analysis if it was not run. A separate simulated mode is available for demos and tests, but it is a different mode.

### What are the main limitations?

Clouds, sensor resolution, classification uncertainty, seasonal differences, and the availability of observations can affect results. Change detection flags patterns; it cannot establish exact causes, legal status, or ecological impact without additional validation.

## 9. Scan notes and documentation caveats

- The source and runtime were checked alongside the manifests and the existing project guides. Generated analysis files, virtual-environment files, package installation directories, caches, and local secret values are not copied into this guide.
- Some existing backend documents are older than the current implementation. For example, the backend README/API contract describe a simulated-only workflow and faster status polling; the current source supports Earth Engine mode, and the frontend polling implementation waits three seconds between status checks. Use the current code and `/api/health` for runtime truth.
- The browser title and frontend branding use **TVA Lens AI**. The local backend health response at the time of this scan reported `mode: earthengine` and Earth Engine connected, but its `service` field still returned `TerraLens AI`, likely from a local `APP_NAME` override. The guide does not expose or reproduce any local secret values.
