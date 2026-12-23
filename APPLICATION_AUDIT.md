# TerraLens AI Application Audit

## Verification Summary

### HTTP 422 Resolution

- Exact root cause: custom-polygon requests were sent correctly, but `AnalyzeRequest.latitude` and `AnalyzeRequest.longitude` remained required fields even when `geometry` was present.
- Fixed by deriving the polygon center for `latitude` and `longitude` and making them optional for geometry-only requests.
- Exact valid polygon-only payload now accepted and starts an Earth Engine analysis.
- Invalid radius 3 km returned: `radius_km (3.0) must be between 0.1 and 2.5`.

| Feature | Expected behavior | Original actual behavior | Root cause | Fix implemented | Final status |
|---|---|---|---|---|---|
| Backend health | Report active mode and EE state | Backend running in Earth Engine mode, EE ready | Configuration/previous server process | Verified current OpenAPI and health endpoint | WORKING |
| Analyze request | POST 202 and analysis ID | Backend accepts valid request | Frontend response-name mismatch | Added live snake/camel mapping and 202 polling | FIXED AND VERIFIED |
| Processing status | 3-second polling with stages | Polling existed but used 250 ms; stages not preserved | API polling implementation | Added 3-second polling and backend stage callbacks | FIXED AND VERIFIED |
| Live results | Measured area and class statistics | Frontend initially had mock/cache assumptions | Hardcoded/mock result mapping and missing backend mapping | Added backend result/hotspot mapping | FIXED AND VERIFIED |
| Location search | Backend regions and coordinates | Frontend used preset locations only | Region endpoint not called | Added live `/api/regions` loading | FIXED AND VERIFIED |
| Satellite images | Backend PNGs, real bounds | Default mock SVG URLs and no live raster bounds | Mock assets and raster source setup | Added absolute PNG URLs and MapLibre image bounds | FIXED AND VERIFIED |
| Satellite basemap | Continuous interactive satellite imagery with a black fallback and no key-warning tiles | Recent Sentinel-2 tiles covered only some areas while CARTO `dark_all` tiles displayed an API-key warning in uncovered areas | The viewport basemap had been replaced by a limited recent Sentinel-2 composite while the unauthenticated CARTO source remained underneath | Restored Esri World Imagery as an opaque, attributed global basemap; removed CARTO; kept Sentinel-2 analysis imagery AOI-scoped | RESTORED AND VERIFIED |
| Pixel inspection | Correct coordinate-to-pixel request | Endpoint mismatch/coordinate names | Frontend used wrong query names | Added `/api/pixel/{id}?lat=&lon=` mapping | FIXED AND VERIFIED |
| AI assistant | Measured answers with fallback | Frontend payload mismatch and catch-swallowed failures | Wrong `prompt`/`analysisId` fields | Added `message`/`analysis_id`, visible errors and local fallback | FIXED AND VERIFIED |
| Validation | Pending when no reference labels | Mock metrics could be shown without validation | Mock validation fallback | Added a zeroed pending result for no analysis/labels | FIXED AND VERIFIED |
| Reports | Real PDF and CSV | PDF endpoint worked; initial mock analysis could request invalid report IDs | Initial store used mock result | Added no-analysis guard and live PDF URL | FIXED AND VERIFIED |
| MapLibre | Load, resize, workers and overlays | Worker failure and style-not-loaded crash | Missing worker URL and premature source creation | Published worker and guarded style-loading/raster updates | FIXED AND VERIFIED |
| Initial state | No fabricated results | Dashboard had demo/mock statistics | Store imported `DEFAULT_ANALYSIS_RESULT` | Added explicit empty/unavailable analysis state | FIXED AND VERIFIED |
| Smoke test | Test simulated and live modes | Asserted only simulated mode | Environment-dependent hardcoded assertion | Accept and verify the active mode | FIXED AND VERIFIED |
| Earth Engine | Connected live satellite processing | Initial local process had stale/uninitialized state | Restart/initialization timing | Verified live EE and real 2019/2026 acquisition | FIXED AND VERIFIED |
| Latest usable observation | 120-day latest Sentinel-2/Dynamic World window | No latest mode existed | Added `latest_available` and date metadata | Verified 2026-08-26 to 2026-12-24, 31 S2 scenes | FIXED AND VERIFIED |
| Custom polygon 422 | Accept Polygon geometry-only requests | Pydantic required lat/lon despite geometry | Derive center from polygon and make lat/lon optional | Verified exact geometry-only payload | FIXED AND VERIFIED |
| Geocoding | Real location search | Search was limited to presets | Added OpenStreetMap Nominatim `/api/geocode` | Madhurawada geocoding verified | FIXED AND VERIFIED |
| Manual validation | Reference-label metrics only when genuine | No labels/import exists | No manual reference dataset | Validation remains pending; no fabricated accuracy | WORKING AS DESIGNED |

## Automated Evidence

- Backend live smoke test: PASSED, 24 PNG layers verified, PDF valid, CORS verified.
- Backend unittest suite: 19 tests passed.
- Frontend production build: passed.
- Frontend lint: passed.
- Browser: live POST and status/result/hotspot requests completed.
- Earth Engine: initialized, authenticated and connected.
- Real Earth Engine analysis: completed for Madhurawada with live Sentinel-2/Dynamic World source.
- Satellite basemap: Esri World Imagery returned valid JPEG tiles at Visakhapatnam, Madhurawada, Rushikonda, Hyderabad, and Bengaluru at zooms 5, 9, 12, 15, and 17; attribution is visible and the fallback is black.

## Hackathon Requirements

| Requirement | Implementation | Verification |
|---|---|---|
| 1. Multi-date imagery | Sentinel-2 2019/2026 seasonal composites | Live Earth Engine source and scene processing |
| 2. Alignment | EPSG:4326 identical-grid computePixels alignment | Live acquisition grid metadata |
| 3. Categorize changes | Dynamic World and spectral change classes | Live result and hotspot classes |
| 4. Estimate changed area | Pixel area, hectares, square metres and km² | Smoke metrics and invariant tests |
| 5. Before/after visualization | Backend PNGs, comparison slider, MapLibre overlays | Browser/API image verification |
| 6. Limitations | Dataset limitation fields and report text | `/api/results` and PDF |
| 7. Interactive view | Region/date/radius/polygon/layers/hotspots | Browser button/API verification |
| 8. Validation | CSV import, metrics and pending status | Pending status verified; manual labels required |

## Remaining Limitations

- Quantitative accuracy, precision, recall, F1 and IoU remain pending until reference labels are imported.
- Gemini credentials are intentionally blank in the local `.env`; deterministic local chat remains available.
- Map/text basemap external tile availability depends on internet connectivity.
