import ee

ee.Initialize(project="tva-lens-ai")

image = ee.ImageCollection(
    "COPERNICUS/S2_SR_HARMONIZED"
)

print("Earth Engine connected successfully")

print(image.first().get("system:index").getInfo())