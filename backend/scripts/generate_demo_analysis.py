"""Generate cached real Earth Engine or simulated demonstration analyses and manifest."""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config  # noqa: E402
from analysis import run_analysis  # noqa: E402
from models import AnalyzeRequest  # noqa: E402
from report import build_analysis_pdf  # noqa: E402

DEMO_CASES = [
    {"location": "Madhurawada", "latitude": 17.82, "longitude": 83.35, "start_year": 2019, "end_year": 2026, "radius_km": 1.0},
    {"location": "Madhurawada (2.5km)", "latitude": 17.82, "longitude": 83.35, "start_year": 2019, "end_year": 2026, "radius_km": 2.5},
    {"location": "Rushikonda", "latitude": 17.7810, "longitude": 83.3850, "start_year": 2019, "end_year": 2026, "radius_km": 1.0},
]


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate demo analyses for offline judging backup.")
    parser.add_argument("--mode", choices=["simulated", "earthengine"], default=config.DATA_MODE)
    args = parser.parse_args()

    manifest = []
    for case in DEMO_CASES:
        aid = f"demo-{case['location'].lower().replace(' ', '-').replace('(', '').replace(')', '')}-{args.mode[:3]}-{uuid.uuid4().hex[:6]}"
        req = AnalyzeRequest(**case)
        print(f"Running {args.mode} analysis '{aid}' for {case['location']} (r={case['radius_km']}km)...")
        run_analysis(aid, req, mode=args.mode)
        st = json.loads((config.DATA_DIR / aid / "status.json").read_text(encoding="utf-8"))
        if st["status"] != "completed":
            print(f"  FAILED: {st.get('error')}")
            manifest.append({
                "analysis_id": aid,
                "location": case["location"],
                "mode": args.mode,
                "status": "failed",
                "error": st.get("error"),
            })
            continue
        pdf = build_analysis_pdf(aid)
        res = json.loads((config.DATA_DIR / aid / "results.json").read_text(encoding="utf-8"))
        print(
            f"  OK in {res['processing_duration_seconds']}s | "
            f"valid={res['valid_area_km2']} km2 | changed={res['changed_area_km2']} km2 | "
            f"pdf={pdf.stat().st_size} bytes"
        )
        manifest.append({
            "analysis_id": aid,
            "location": case["location"],
            "start_year": case["start_year"],
            "end_year": case["end_year"],
            "radius_km": case["radius_km"],
            "mode": args.mode,
            "status": "completed",
            "changed_area_km2": res["changed_area_km2"],
            "valid_area_km2": res["valid_area_km2"],
            "valid_percent": res["valid_percent"],
            "processing_duration_seconds": res["processing_duration_seconds"],
            "report_available": pdf.exists(),
            "generated_at": datetime.now(timezone.utc).isoformat(),
        })

    manifest_path = config.DATA_DIR / "demo_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Saved manifest to {manifest_path}")
    return 0 if all(m["status"] == "completed" for m in manifest) else 1


if __name__ == "__main__":
    sys.exit(main())

