"""Live Google Earth Engine integration check for circular and polygon AOIs."""

from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config  # noqa: E402
from analysis import run_analysis  # noqa: E402
from models import AnalyzeRequest  # noqa: E402


def main() -> int:
    cases = [
        (
            "live-m11-radius",
            AnalyzeRequest(
                location="Madhurawada",
                latitude=17.82,
                longitude=83.35,
                start_year=2019,
                end_year=2026,
                radius_km=1.0,
                force_refresh=True,
            ),
        ),
        (
            "live-m11-polygon",
            AnalyzeRequest(
                location="Madhurawada Polygon",
                latitude=17.82,
                longitude=83.35,
                start_year=2019,
                end_year=2026,
                radius_km=None,
                geometry={
                    "type": "Polygon",
                    "coordinates": [[
                        [83.342, 17.812],
                        [83.358, 17.814],
                        [83.360, 17.826],
                        [83.344, 17.828],
                        [83.340, 17.818],
                        [83.342, 17.812],
                    ]],
                },
                force_refresh=True,
            ),
        ),
    ]

    exit_code = 0
    for aid, req in cases:
        run_analysis(aid, req, mode="earthengine")
        st = json.loads((config.DATA_DIR / aid / "status.json").read_text(encoding="utf-8"))
        print(f"=== {aid}: status={st['status']} ===")
        if st["status"] != "completed":
            print("  ERROR:", st.get("error"))
            exit_code = 1
            continue
        res = json.loads((config.DATA_DIR / aid / "results.json").read_text(encoding="utf-8"))
        meta = json.loads((config.DATA_DIR / aid / "metadata.json").read_text(encoding="utf-8"))
        inv = res["invariants"]
        m = res["metrics"]
        dq = res["data_quality"]
        print(
            f"  selected_pixels={inv['selected_pixels']} | valid={inv['valid_pixels']} | "
            f"uncertain={inv['uncertain_pixels']} | confident={inv['confident_pixels']}"
        )
        print(
            f"  raw_changed={inv['raw_changed_pixels']} | filtered_out={inv['filtered_out_pixels']} | "
            f"retained_changed={inv['retained_changed_pixels']} | unchanged={inv['unchanged_pixels']}"
        )
        print(
            f"  changed_area_km2={m['changed_area_km2']} | changed_area_m2={m['changed_area_m2']} | "
            f"changed_area_pct={m['changed_area_pct']}%"
        )
        print(f"  data_status={m['data_status']} | data_quality={dq['status']}")
        print(
            f"  before S2/DW={meta['before_period']['s2_scene_count']}/{meta['before_period']['dw_scene_count']} "
            f"({meta['before_period']['first_acquisition_date']}..{meta['before_period']['last_acquisition_date']}) | "
            f"after S2/DW={meta['after_period']['s2_scene_count']}/{meta['after_period']['dw_scene_count']} "
            f"({meta['after_period']['first_acquisition_date']}..{meta['after_period']['last_acquisition_date']})"
        )
        print(
            f"  invariants_ok={dq['area_invariants_ok']} | matrix_ok={dq['matrix_consistent']} | "
            f"spectral_only_px={dq['spectral_only_change_pixels']}"
        )
        lbl_lines = (config.DATA_DIR / aid / "labels.csv").read_text(encoding="utf-8").strip().splitlines()
        print(f"  validation_sample_count={max(0, len(lbl_lines) - 1)}")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
