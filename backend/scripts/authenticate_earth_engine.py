"""Local interactive Google Earth Engine authentication utility for TerraLens AI.

Usage (from backend/ directory):
    .\\venv\\Scripts\\python.exe scripts/authenticate_earth_engine.py
    .\\venv\\Scripts\\python.exe scripts/authenticate_earth_engine.py --reauth
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Authenticate Google Earth Engine locally.")
    parser.add_argument(
        "--reauth",
        action="store_true",
        help="Force interactive browser re-authentication.",
    )
    args = parser.parse_args()

    project_id = config.EE_PROJECT
    if not project_id or project_id.lower() in {"your_google_cloud_project_id", "changeme"}:
        print("ERROR: EE_PROJECT is not configured in backend/.env.")
        return 1

    import ee

    initialized = False
    if not args.reauth:
        try:
            print(f"Checking existing Earth Engine authorization for project '{project_id}'...")
            ee.Initialize(project=project_id)
            initialized = True
            print("Existing Earth Engine authorization is valid.")
        except Exception:
            print("Existing authorization unavailable or expired; launching browser authentication...")

    if not initialized:
        ee.Authenticate(auth_mode="localhost")
        ee.Initialize(project=project_id)

    result = ee.Number(42).getInfo()
    if result != 42:
        print(f"ERROR: Connectivity test failed. Expected 42, received {result!r}")
        return 1

    print(f"SUCCESS: Earth Engine connected for project '{project_id}'. ee.Number(42).getInfo() == {result}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

