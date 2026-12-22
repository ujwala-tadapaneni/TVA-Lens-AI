# TerraLens AI — 5-Minute Hackathon Demo Guide

1. **Problem & Provenance (30s):** Show `/api/health` (`DATA_MODE`, live EE status) and explain PS 6.
2. **Before/After Analysis (90s):** Load Madhurawada (2019 vs 2026, 1 km) from cached history (`GET /api/history`) or run live. Toggle `before.png`, `after.png`, `urban_expansion.png`, `vegetation_loss.png`, `water_loss.png`, `uncertain.png`.
3. **Explainable Pixel & Hotspots (60s):** Click a pixel (`GET /api/pixel/{id}?lat=17.82&lon=83.35`) to show Dynamic World class, probabilities, NDVI/NDWI/NDBI evidence, and ranked 5×5 GeoJSON hotspots.
4. **Validation Honesty (45s):** Show `validation_status: "pending"` / blind review PDF sheet (`GET /api/validation/{id}/sheet`) and explain why model probability ≠ accuracy.
5. **AI Assistant & Report (45s):** Ask `POST /api/chat` a grounded question and download the PDF (`GET /api/report/{id}`).
6. **Offline Fallback:** If internet drops, open pre-generated analyses in `backend/data/demo_manifest.json` (`local_statistics` fallback runs automatically).

