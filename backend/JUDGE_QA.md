# TerraLens AI — Judge Q&A

- **What is your original contribution?** Multi-temporal compositing, exact-grid alignment, confidence/uncertainty filtering, 9×9 transformation matrix, deduplicated area accounting, spectral evidence assessment, 5×5 hotspot ranking, blind manual validation workflow, explainable pixel API, PDF reporting, and full-stack integration.
- **Did you train your own model?** No — we use pretrained `GOOGLE/DYNAMICWORLD/V1` probabilities responsibly and state that explicitly.
- **Why Sentinel-2 & Dynamic World?** Free, publicly available, 10–20 m resolution, global coverage, paired with near-real-time 9-class probabilities and `SCL` cloud masking.
- **Why compare matching seasonal periods?** Comparing Jan–Mar 2019 vs Jan–Mar 2026 minimizes seasonal crop/phenology false positives.
- **How do you prevent double counting?** Overlapping categories (e.g., `trees -> built`) are combined with boolean union so each changed pixel is counted once in `changed_area_km2`.
- **How do you handle uncertainty & clouds?** `SCL` masks clouds/shadows/cirrus; pixels below `MIN_CLASS_PROBABILITY=0.50` or `MIN_VALID_OBSERVATIONS=2` are flagged `uncertain`.
- **How do you validate accuracy?** Stratified ~100-sample `labels.csv` and blind review PDF sheet compute TP/TN/FP/FN, accuracy, precision, recall, F1, and IoU upon import.
- **Can it confirm illegal construction?** No — satellite imagery detects physical land-cover changes and flags review priorities; legal compliance requires field verification and zoning records.
- **What if internet fails during judging?** Pre-generated analyses persist in `backend/data/` and the assistant falls back deterministically to `local_statistics`.

