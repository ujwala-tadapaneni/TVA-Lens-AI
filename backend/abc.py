"""Standalone Earth Engine connectivity smoke-check."""

import ee

from config import EE_PROJECT


if not EE_PROJECT:
    raise SystemExit("EE_PROJECT is not configured. Set it in backend/.env.")

ee.Initialize(project=EE_PROJECT)
collection = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")

print("Earth Engine connected successfully")
print(collection.first().get("system:index").getInfo())