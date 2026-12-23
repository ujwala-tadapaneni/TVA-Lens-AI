# TerraLens AI — Backend API Contract

**Base URL (Local Development):** `http://127.0.0.1:8000`  
**Interactive Docs:** `http://127.0.0.1:8000/docs` (Swagger) | `http://127.0.0.1:8000/redoc` (ReDoc)  
**Current Data Mode:** `simulated`

> **Frontend Integration Note:**  
> The backend currently runs in `simulated` mode so the Next.js + MapLibre GL JS frontend can be integrated and tested end-to-end without Google Earth Engine or Gemini credentials. Every analysis response includes `"mode": "simulated"`, which should be surfaced in the UI so synthetic outputs are never presented as real satellite observations.

---

## General Conventions

- **Measurement Units:**
  - Areas: square kilometers (`km²`, field suffix `_km2`)
  - Distances/Radius: kilometers (`km`, field suffix `_km`)
  - Coverage: percentage (`%`, field suffix `_pct`)
  - Coordinates: WGS84 decimal degrees (`latitude`, `longitude`)
  - GeoJSON Polygon coordinates: `[longitude, latitude]` order (closed ring)
- **Geographical Bounds Ordering:**
  - `bounds` object: `{ "west": min_lon, "south": min_lat, "east": max_lon, "north": max_lat }`
  - `bbox` array: `[west, south, east, north]`
  - For MapLibre GL JS `image` source coordinates (clockwise from top-left):
    ```ts
    [
      [bounds.west, bounds.north], // top-left
      [bounds.east, bounds.north], // top-right
      [bounds.east, bounds.south], // bottom-right
      [bounds.west, bounds.south], // bottom-left
    ]
    ```
- **Map Image URL Handling:**
  - Layer URLs returned by `/api/layers/{id}` are relative paths such as `/outputs/96783a120640/urban_expansion.png`.
  - Prepend the backend base URL (`http://127.0.0.1:8000`) to form the full URL.
  - All change overlays are transparent `RGBA` PNGs ready to layer directly over satellite imagery or MapLibre basemaps.
- **Error Response Structure:**
  ```json
  {
    "detail": "Human-readable error description"
  }
  ```
- **Standard HTTP Status Codes:**
  - `200 OK` — Successful retrieval
  - `202 Accepted` — Analysis job accepted for background processing
  - `404 Not Found` — Unknown `analysis_id` or unapproved/missing output file
  - `409 Conflict` — Analysis is still `processing` or `failed`
  - `422 Unprocessable Entity` — Request validation failure (dates, coordinates, radius, polygon, out-of-bounds pixel)
  - `429 Too Many Requests` — Concurrent analysis capacity exceeded

---

## Endpoints

### 1. `GET /api/health`
Returns backend availability, active data mode, supported years, geographical limits, and job capacity.

**Example Response (`200`):**
```json
{
  "status": "ok",
  "service": "TerraLens AI",
  "mode": "simulated",
  "supported_years": { "min": 2019, "max": 2026 },
  "geographical_limits": {
    "min_radius_km": 0.1,
    "max_radius_km": 2.5,
    "max_area_km2": 25.0
  },
  "capacity": {
    "active_jobs": 0,
    "max_concurrent_jobs": 4
  }
}
```

### 2. `GET /api/regions`
Returns suggested regions (`Visakhapatnam`, `Madhurawada`, `Rushikonda`).

**Example Response (`200`):**
```json
{
  "regions": [
    {
      "name": "Visakhapatnam",
      "latitude": 17.6868,
      "longitude": 83.2185,
      "default_radius_km": 1.5,
      "description": "Coastal port city experiencing urban expansion and shoreline dynamics."
    },
    {
      "name": "Madhurawada",
      "latitude": 17.82,
      "longitude": 83.35,
      "default_radius_km": 1.0,
      "description": "Rapidly developing IT and residential corridor north of Visakhapatnam."
    },
    {
      "name": "Rushikonda",
      "latitude": 17.7825,
      "longitude": 83.3855,
      "default_radius_km": 1.0,
      "description": "Coastal hill and beach zone with mixed vegetation and built-up changes."
    }
  ]
}
```

### 3. `GET /api/dates`
Returns supported analysis years (`2019`–`2026`).

**Example Response (`200`):**
```json
{
  "years": [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
  "min_year": 2019,
  "max_year": 2026
}
```

### 4. `POST /api/analyze`
Validates the request, creates an `analysis_id`, and starts background processing.

**Request Body:**
```json
{
  "location": "Madhurawada",
  "latitude": 17.82,
  "longitude": 83.35,
  "start_year": 2019,
  "end_year": 2026,
  "radius_km": 1,
  "geometry": null
}
```
The frontend `location` label is descriptive only. A radius selection uses the submitted center and `radius_km`; `geometry` is `null`. A polygon selection submits a closed GeoJSON `Polygon` with `[lon, lat]` coordinates, sets `radius_km` to `null`, and is limited to `25.0 km²`. The backend rasterizes only the selected geometry at pixel centers; the surrounding rectangle is a storage grid, not the analysis area.

**Example Response (`202`):**
```json
{
  "analysis_id": "96783a120640",
  "status": "processing",
  "stage": "queued",
  "progress": 0,
  "mode": "simulated"
}
```

### 5. `GET /api/status/{id}`
Poll this endpoint every `3` seconds after `POST /api/analyze` until `status` becomes `"completed"` or `"failed"`.

**Example Response (`200`):**
```json
{
  "analysis_id": "96783a120640",
  "status": "completed",
  "stage": "completed",
  "progress": 100,
  "mode": "simulated"
}
```

### 6. `GET /api/results/{id}`
Returns area statistics, land-cover distributions, transformation matrix, summary, and limitations. Returns `409` if still processing.
The response includes `analysis_selection` (`mode`, exact polygon geometry, center, radius where applicable, and rasterized selected area). Area statistics, masks, hotspot footprints, and exported maps are restricted to that AOI.

**Example Response (`200`):**
```json
{
  "analysis_id": "96783a120640",
  "location": "Madhurawada",
  "latitude": 17.82,
  "longitude": 83.35,
  "start_year": 2019,
  "end_year": 2026,
  "radius_km": 1.0,
  "mode": "simulated",
  "generated_at": "2026-12-22T15:28:52.242669+00:00",
  "metrics": {
    "total_area_km2": 4.0,
    "valid_analyzed_area_km2": 2.7508,
    "changed_area_km2": 1.4588,
    "vegetation_loss_km2": 1.1274,
    "vegetation_gain_km2": 0.104,
    "urban_expansion_km2": 0.9424,
    "agricultural_loss_km2": 0.1985,
    "water_loss_km2": 0.1194,
    "water_gain_km2": 0.0,
    "bare_ground_changes_km2": 0.4258,
    "uncertain_area_km2": 0.0957,
    "valid_coverage_pct": 68.77
  },
  "land_cover_distribution": {
    "before": {
      "vegetation": { "area_km2": 1.3997, "percentage": 50.88 },
      "urban": { "area_km2": 0.1738, "percentage": 6.32 },
      "agriculture": { "area_km2": 0.5476, "percentage": 19.91 },
      "water": { "area_km2": 0.3286, "percentage": 11.95 },
      "bare_ground": { "area_km2": 0.301, "percentage": 10.94 }
    },
    "after": {
      "vegetation": { "area_km2": 0.3762, "percentage": 13.68 },
      "urban": { "area_km2": 1.1162, "percentage": 40.58 },
      "agriculture": { "area_km2": 0.3491, "percentage": 12.69 },
      "water": { "area_km2": 0.2092, "percentage": 7.61 },
      "bare_ground": { "area_km2": 0.7, "percentage": 25.45 }
    }
  },
  "transformation_matrix": {
    "vegetation": { "vegetation": 0.2722, "urban": 0.8345, "agriculture": 0.0, "water": 0.0, "bare_ground": 0.293 },
    "urban": { "vegetation": 0.0, "urban": 0.1738, "agriculture": 0.0, "water": 0.0, "bare_ground": 0.0 },
    "agriculture": { "vegetation": 0.0906, "urban": 0.1079, "agriculture": 0.3491, "water": 0.0, "bare_ground": 0.0 },
    "water": { "vegetation": 0.0, "urban": 0.0, "agriculture": 0.0, "water": 0.2092, "bare_ground": 0.1194 },
    "bare_ground": { "vegetation": 0.0134, "urban": 0.0, "agriculture": 0.0, "water": 0.0, "bare_ground": 0.2876 }
  },
  "summary": "Simulated analysis for Madhurawada (2019-2026) detected 1.4588 km^2 of total land transformation across 2.7508 km^2 of valid analyzed area. Primary drivers include 0.9424 km^2 of urban expansion and 1.1274 km^2 of vegetation loss.",
  "dataset_limitations": [
    "Simulated mode uses synthetic pixel grids rather than live satellite scenes.",
    "Do not interpret simulated outputs as real-world geographical evidence.",
    "Cloud/shadow exclusion and uncertainty masks are synthetically generated."
  ]
}
```

### 7. `GET /api/layers/{id}`
Returns geographic bounds and image URLs for all 11 layers (`before`, `after`, `vegetation_loss`, `vegetation_gain`, `urban_expansion`, `agricultural_loss`, `water_loss`, `water_gain`, `bare_ground_changes`, `changed`, `uncertain`).

### 8. `GET /api/pixel/{id}?lat=17.82&lon=83.35`
Query parameters: `lat` (float, `-90..90`), `lon` (float, `-180..180`). Returns `422` if outside the analysis bounds or the selected AOI.

### 9. `GET /api/hotspots/{id}`
Returns up to 5 ranked change hotspots with `rank`, `hotspot_id`, `severity`, `center_lat`, `center_lon`, `bounds`, `changed_area_km2`, `changed_pixels`, `dominant_change`.

### 10. `GET /api/validation/{id}`
Returns measured validation statistics if available, or `"status": "pending"`.

### 11. `POST /api/chat`
Request body: `{ "analysis_id": "96783a120640", "message": "How much vegetation was lost?" }`  
Returns deterministic local statistics-based answer (`mode: "simulated"`).

### 12. `GET /api/report/{id}`
Returns a downloadable `application/pdf` report (`terralens-report-{id}.pdf`).

### 13. `GET /outputs/{id}/{filename}`
Serves approved PNG image layers only. Any unapproved file or path traversal returns `404`.

### Satellite map tiles: `GET /api/satellite/tiles/{z}/{x}/{y}.png`
Returns an `image/png` tile rendered from a recent, cloud-masked Sentinel-2 true-color composite. Earth Engine credentials remain server-side; tile responses are cached for 15 minutes. Returns `503` if Earth Engine imagery is unavailable. This endpoint is an optional Sentinel-2 composite, not the global map basemap; cloudy or unavailable pixels should reveal the underlying basemap rather than be treated as missing map coverage.

---

## Earth Engine Diagnostic Endpoints (Mission 02)

### 14. `GET /api/earth-engine/status`
Returns fast, cached Earth Engine status (`enabled`, `configured`, `initialized`, `authenticated`, `connected`, `status`, `last_checked`, `error`). Never exposes tokens, credentials, or private filesystem paths.

### 15. `GET /api/earth-engine/datasets`
Returns cached Sentinel-2 (`COPERNICUS/S2_SR_HARMONIZED`) and Dynamic World (`GOOGLE/DYNAMICWORLD/V1`) verification metadata, tested periods, available bands, and actual image counts.

### 16. `POST /api/earth-engine/test`
Executes a cooldown-protected connectivity, dataset, and lightweight NDVI test over the fixed Madhurawada region (`lon=83.35, lat=17.82, radius=1km`). Does not accept arbitrary Earth Engine expressions.

### Backward-Compatible `GET /api/health` Addition
Preserves all Mission 01 fields and adds:
```json
"earth_engine": {
  "enabled": true,
  "configured": true,
  "connected": false,
  "status": "unverified"
},
"storage_mode": "supabase",
"supabase_configured": true,
"database_connected": true,
"storage_connected": true
```
The storage connection flags reflect a successful read-only table/bucket check and are cached briefly. They are false when credentials are missing or connectivity has not been verified. Earth Engine health remains a fast in-memory check and does not run live queries on every request.

## Private Supabase history

When `STORAGE_MODE=supabase`, analysis-specific routes require
`Authorization: Bearer <Supabase access token>`. The backend validates the token
with Supabase Auth and derives the owner ID from that verified user; it never
accepts an owner ID from the request body. The public landing page and health,
geocoding, date, region, and basemap endpoints remain public.

Each accepted `POST /api/analyze` receives a distinct 32-character lowercase
hexadecimal ID and a `202 Accepted` response. Its original request and plotted
geometry are saved before processing; completed results, validation state, a
PDF report, and a checksummed private ZIP are saved before the history status is
marked completed. Failed processing or incomplete uploads remain failed and
can be rerun as a new analysis.

`GET /api/history` is owner-scoped and supports `limit`, `offset`, `search`,
`status`, `year` (start year), `mode`, and `selection_type` filters.
`GET /api/history/{analysis_id}` returns one owned record, and
`GET /api/history/{analysis_id}/archive` streams its ZIP after ownership and
SHA-256 verification. `GET /api/report/{analysis_id}` streams its PDF with the
same checks. Protected `/outputs/{analysis_id}/{filename}` routes restore
approved files from the private archive when the local cache is absent.

No database migration is required: the integration uses the provisioned
`public.terralens_searches` table and private `terralens-private` bucket.
