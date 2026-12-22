"""Standalone live Google Earth Engine verification script for TerraLens AI.

Usage (from backend/ directory):
    .\\venv\\Scripts\\python.exe scripts/verify_earth_engine.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config  # noqa: E402
from services import earth_engine_service as ee_service  # noqa: E402


def main() -> int:
    print("=== TerraLens AI — Earth Engine Verification ===")
    print(f"DATA_MODE: {config.DATA_MODE}")
    print(f"EE_ENABLED: {config.EE_ENABLED}")
    print(f"EE_PROJECT configured: {bool(config.EE_PROJECT)}")
    print(f"EE_TIMEOUT_SECONDS: {config.EE_TIMEOUT_SECONDS}")
    print(
        f"Test region: {ee_service.TEST_LOCATION_NAME} "
        f"(lon={ee_service.TEST_LONGITUDE}, lat={ee_service.TEST_LATITUDE}, "
        f"radius={ee_service.TEST_RADIUS_METERS}m)"
    )

    diag = ee_service.get_connection_diagnostics(run_ndvi=True)
    conn = diag.get("connection", {})
    arith = conn.get("arithmetic_test", {})

    print("\n[1] Connection & Arithmetic Test")
    print(f"    Status: {conn.get('status')} | Connected: {conn.get('connected')}")
    print(f"    ee.Number(42).getInfo(): {arith.get('actual')} (passed={arith.get('passed')})")
    if arith.get("duration_ms") is not None:
        print(f"    Duration: {arith['duration_ms']} ms")
    if conn.get("error"):
        err = conn["error"]
        print(f"    ERROR [{err.get('category')}]: {err.get('message')}")
        print(f"    ACTION: {err.get('action')}")
        print(f"\nDiagnostics saved to: {ee_service.DIAGNOSTICS_FILE}")
        return 1

    print("\n[2] Dataset Verification")
    all_ok = True
    datasets = diag.get("datasets", {})
    for ds_key in ("sentinel2", "dynamic_world"):
        ds = datasets.get(ds_key, {})
        print(f"  - {ds.get('collection_id', ds_key)}")
        for period_label, info in ds.get("periods", {}).items():
            cnt = info.get("image_count", 0)
            bands_ok = info.get("all_required_bands_present", False)
            ex_id = info.get("example_image_id")
            ex_date = info.get("example_date")
            missing = info.get("missing_bands", [])
            print(
                f"      {period_label} ({info['start_date']} to {info['end_date_exclusive']}): "
                f"count={cnt}, bands_ok={bands_ok}, example_date={ex_date}, example_id={ex_id}"
            )
            if missing:
                print(f"        missing_bands={missing}")
                all_ok = False
            if cnt == 0:
                all_ok = False
            if ds_key == "dynamic_world" and cnt > 0:
                print(
                    f"        valid_pixels_available={info.get('valid_pixels_available')} "
                    f"(count={info.get('valid_pixel_count')})"
                )

    print("\n[3] Lightweight NDVI Verification")
    ndvi = diag.get("ndvi_check") or {}
    print(f"    Status: {ndvi.get('status')}")
    print(f"    Period: {ndvi.get('observation_period')}")
    print(f"    Image count: {ndvi.get('image_count')}")
    print(f"    Mean NDVI: {ndvi.get('mean_ndvi')}")
    print(f"    Valid pixels: {ndvi.get('valid_pixel_count')}")
    print(f"    Duration: {ndvi.get('duration_ms')} ms")
    if ndvi.get("status") != "ok":
        all_ok = False

    print(f"\nTotal verification duration: {diag.get('total_duration_ms')} ms")
    print(f"Saved sanitized diagnostics to: {ee_service.DIAGNOSTICS_FILE}")

    if not all_ok:
        print("\nWARNING: One or more dataset/NDVI checks did not succeed. Inspect output above.")
        return 2

    print("\nLIVE EARTH ENGINE VERIFICATION PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())

