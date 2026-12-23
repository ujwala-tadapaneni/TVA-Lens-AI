# TerraLens AI Bug Fix Report

## Original Problem

The frontend appeared to load, but backend analysis results were not being delivered consistently through the complete UI workflow.

## Root Causes

- Frontend request and response field names differed from FastAPI.
- Status polling was too fast and did not expose backend stages.
- Initial Zustand state depended on mock/demo results.
- Mock mode could remain enabled when `NEXT_PUBLIC_USE_MOCK` was omitted.
- Live region, validation and report behavior used mock assumptions.
- MapLibre raster sources and workers were not initialized correctly.
- The smoke test was configured only for simulated mode.

## Corrections

- Centralized live Axios API handling.
- Added HTTP 202 support, 3-second status polling and result/hotspot retrieval.
- Added backend region loading.
- Replaced initial mock state with an explicit no-analysis state.
- Added pending validation state instead of fabricated metrics.
- Added backend PNG resolution and MapLibre bounds.
- Added MapLibre worker and style-load guards.
- Updated smoke test for either simulated or Earth Engine mode.
- Added Windows launcher and setup documentation.

## Verification

- 19 backend tests passed.
- Live smoke test passed.
- Frontend build passed.
- Frontend lint passed.
- Browser button submitted a real POST and retrieved live status/results/hotspots.
- Earth Engine was initialized and completed a real Madhurawada analysis.

## Remaining Manual Work

- Import genuine reference labels for accuracy/precision/recall/F1/IoU validation.
- Add a Gemini key/model only if AI chat text generation is desired; local measured chat remains functional.
