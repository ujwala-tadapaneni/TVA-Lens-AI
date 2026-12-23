# TerraLens AI — Methodology & Scientific Limitations

## 1. Satellite Datasets & Provenance
- **Primary Optical Imagery:** `COPERNICUS/S2_SR_HARMONIZED` (Sentinel-2 Level-2A surface reflectance, bands `B2, B3, B4, B8, B11, B12, SCL`).
- **Pretrained Land-Cover Source:** `GOOGLE/DYNAMICWORLD/V1` (9 probability bands: `water`, `trees`, `grass`, `flooded_vegetation`, `crops`, `shrub_and_scrub`, `built`, `bare`, `snow_and_ice`).
- **Original Team Contribution:** Multi-temporal compositing, identical-grid alignment, confidence/uncertainty filtering, 9×9 transformation matrix, deduplicated area accounting, spectral evidence checks, hotspot ranking, manual validation workflow, PDF reporting, and API/UI integration. Dynamic World is a pretrained external model, not trained by our team.

## 2. Preprocessing & Alignment
- Both historical and recent periods use matching seasonal windows (default Jan–Mar, exclusive end month) to reduce phenological false positives.
- Sentinel-2 `SCL` masking excludes no-data (0), saturated/defective (1), cloud shadows (3), medium/high probability clouds (8, 9), cirrus (10), and snow/ice (11).
- Temporal median compositing preserves physical reflectance scaling (`DN / 10000`).
- Both periods are retrieved onto an identical `EPSG:4326` grid (`width × height`, affine transform, origin, and bounds) via Earth Engine `computePixels`.
- Resampling 20 m SWIR bands (`B11`, `B12`) onto the output grid does not create new 10 m spatial detail.
- Search results only navigate the map. Analysis requires a user-plotted radius center or polygon. Circle masks use geodesic distance; polygon masks test each grid-cell center against the outer ring and holes. Pixels outside the selection are excluded from inference, statistics, validation samples, hotspots, and exported map pixels.

## 3. Classification & Uncertainty
- Dynamic World class probabilities are averaged across valid observations per window.
- Top class probability (`MIN_CLASS_PROBABILITY=0.50`) and observation count (`MIN_VALID_OBSERVATIONS=2`) flag weakly supported pixels as `uncertain` instead of forcing fake labels.

## 4. Spectral Indices (Supporting Evidence)
- `NDVI = (B8 - B4) / (B8 + B4)`
- `NDWI = (B3 - B8) / (B3 + B8)`
- `NDBI = (B11 - B8) / (B11 + B8)`
- `MNDWI = (B3 - B11) / (B3 + B11)`
- `BSI = ((B11 + B4) - (B8 + B2)) / ((B11 + B4) + (B8 + B2))`

## 5. Change Detection & Area Accounting
- Complete 9×9 transformation matrix (pixels, `km²`, hectares, `%`).
- **No Double Counting:** Overlapping categories (e.g. `trees -> built` appears in both `tree_loss` and `urban_expansion`) are combined via boolean union for `changed_area_km2`.
- Explicit grouping: Vegetation = `{trees, grass, flooded_vegetation, shrub_and_scrub}`; Tree = `{trees}`.
- Local equirectangular pixel area correction (`cos(mean_lat)`) avoids Web Mercator distortion.
- Total selected area is the sum of selected grid-cell areas; valid coverage uses only those selected cells. Boundary area is therefore approximated at the analysis grid resolution, and pixel inspection rejects clicks outside the exact AOI or its rasterized cells.

## 6. Validation & Limitations
- Stratified ~100-sample `labels.csv` and blind review PDF sheet hide predictions during manual annotation.
- Validation stays `"pending"` until labeled CSV rows are imported via `POST /api/validation/{id}/import`.
- Model probabilities are never treated as ground-truth accuracy.
- Satellite detections cannot confirm illegal construction, exact carbon emissions, or exact biodiversity loss.
