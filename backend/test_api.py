"""Automated unit and integration tests for the TerraLens AI backend."""

from __future__ import annotations

import io
import json
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

import analysis
import main
from analysis import (
    AGRICULTURE,
    BARE_GROUND,
    URBAN,
    VEGETATION,
    WATER,
    compute_change_statistics,
    write_status,
)
from config import DATA_DIR


class TerraLensBackendTests(unittest.TestCase):
    """Comprehensive backend test suite for Mission 01."""

    def setUp(self) -> None:
        main.config.DATA_MODE = "simulated"
        main.config.GEMINI_API_KEY = ""
        main.config.GEMINI_MODEL = ""
        self._cloud = main.CLOUD
        main.CLOUD = None
        self.client = TestClient(main.app)
        self.created_ids: list[str] = []

    def tearDown(self) -> None:
        main.CLOUD = self._cloud
        for aid in self.created_ids:
            target = DATA_DIR / aid
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)

    def test_status_updates_replace_file_atomically(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            analysis_dir = Path(temp_dir)
            initial = {"status": "processing", "progress": 10}
            updated = {"status": "processing", "progress": 50}
            write_status(analysis_dir, initial)
            replacement_started = threading.Event()
            allow_replacement = threading.Event()
            reader_started = threading.Event()
            reader_finished = threading.Event()
            observed: list[dict[str, Any]] = []
            original_replace = analysis.os.replace

            def pause_replacement(source: Path, destination: Path) -> None:
                replacement_started.set()
                if not allow_replacement.wait(timeout=5):
                    raise TimeoutError("Timed out waiting to allow atomic status replacement")
                original_replace(source, destination)

            def read_during_replacement() -> None:
                reader_started.set()
                try:
                    observed.append(main._load_status(analysis_dir))
                finally:
                    reader_finished.set()

            with patch.object(analysis.os, "replace", side_effect=pause_replacement):
                writer = threading.Thread(target=write_status, args=(analysis_dir, updated))
                writer.start()
                reader = threading.Thread(target=read_during_replacement)
                try:
                    self.assertTrue(replacement_started.wait(timeout=5))
                    reader.start()
                    self.assertTrue(reader_started.wait(timeout=5))
                    self.assertFalse(reader_finished.wait(timeout=0.05))
                finally:
                    allow_replacement.set()
                    writer.join(timeout=5)
                    if reader.ident is not None:
                        reader.join(timeout=5)

            self.assertFalse(writer.is_alive())
            self.assertFalse(reader.is_alive())
            self.assertEqual(observed, [updated])

    def _wait_for_completion(self, analysis_id: str, timeout: float = 10.0) -> dict:
        deadline = time.time() + timeout
        while time.time() < deadline:
            res = self.client.get(f"/api/status/{analysis_id}")
            self.assertEqual(res.status_code, 200)
            body = res.json()
            if body["status"] == "completed":
                return body
            if body["status"] == "failed":
                self.fail(f"Analysis failed unexpectedly: {body}")
            time.sleep(0.05)
        self.fail(f"Analysis {analysis_id} timed out")

    def test_sentinel2_map_tile_endpoint(self) -> None:
        tile_bytes = b"\x89PNG\r\n\x1a\nmock-tile"
        with patch(
            "main.ee_service.get_sentinel2_map_tile",
            return_value=tile_bytes,
        ) as get_tile:
            response = self.client.get("/api/satellite/tiles/9/374/230.png")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, tile_bytes)
        self.assertEqual(response.headers["content-type"], "image/png")
        self.assertEqual(response.headers["cache-control"], "public, max-age=900")
        get_tile.assert_called_once_with(9, 374, 230)

        self.assertEqual(
            self.client.get("/api/satellite/tiles/9/512/230.png").status_code,
            404,
        )

    def test_sentinel2_map_tile_unavailable_response(self) -> None:
        with patch(
            "main.ee_service.get_sentinel2_map_tile",
            side_effect=main.ee_service.SatelliteTileError("Earth Engine unavailable"),
        ):
            response = self.client.get("/api/satellite/tiles/9/374/230.png")

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json()["detail"],
            "Satellite imagery is temporarily unavailable.",
        )

    # ------------------------------------------------------------------
    # Core Test 1: Invalid request handling
    # ------------------------------------------------------------------
    def test_invalid_request_handling(self) -> None:
        base = {
            "location": "Madhurawada",
            "latitude": 17.82,
            "longitude": 83.35,
            "start_year": 2019,
            "end_year": 2026,
            "radius_km": 1.0,
            "geometry": None,
        }

        # start_year >= end_year
        bad_dates = {**base, "start_year": 2025, "end_year": 2022}
        self.assertEqual(self.client.post("/api/analyze", json=bad_dates).status_code, 422)

        # Year out of 2019-2026 range
        bad_year = {**base, "start_year": 2015}
        self.assertEqual(self.client.post("/api/analyze", json=bad_year).status_code, 422)

        # Invalid coordinates
        bad_coords = {**base, "latitude": 120.0}
        self.assertEqual(self.client.post("/api/analyze", json=bad_coords).status_code, 422)

        # Oversized radius
        bad_radius = {**base, "radius_km": 5.0}
        self.assertEqual(self.client.post("/api/analyze", json=bad_radius).status_code, 422)

        # Unclosed polygon
        unclosed_poly = {
            **base,
            "geometry": {
                "type": "Polygon",
                "coordinates": [[[83.34, 17.81], [83.36, 17.81], [83.36, 17.83], [83.34, 17.83]]],
            },
        }
        self.assertEqual(self.client.post("/api/analyze", json=unclosed_poly).status_code, 422)

        # Oversized polygon (> 25 km^2)
        huge_poly = {
            **base,
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [[83.0, 17.5], [83.5, 17.5], [83.5, 18.0], [83.0, 18.0], [83.0, 17.5]]
                ],
            },
        }
        self.assertEqual(self.client.post("/api/analyze", json=huge_poly).status_code, 422)

    # ------------------------------------------------------------------
    # Core Test 2: Overlapping change category calculations
    # ------------------------------------------------------------------
    def test_overlapping_change_category_deduplication(self) -> None:
        # 2x2 grid:
        # (0,0): VEGETATION -> URBAN  (counts in vegetation_loss AND urban_expansion)
        # (0,1): AGRICULTURE -> URBAN (counts in agricultural_loss AND urban_expansion)
        # (1,0): WATER -> BARE_GROUND (counts in water_loss AND bare_ground_changes)
        # (1,1): VEGETATION -> VEGETATION (unchanged)
        before = np.array([[VEGETATION, AGRICULTURE], [WATER, VEGETATION]], dtype=np.uint8)
        after = np.array([[URBAN, URBAN], [BARE_GROUND, VEGETATION]], dtype=np.uint8)
        valid = np.ones((2, 2), dtype=bool)
        uncertain = np.zeros((2, 2), dtype=bool)

        stats = compute_change_statistics(
            before=before,
            after=after,
            valid_mask=valid,
            uncertain_mask=uncertain,
            pixel_area_km2=0.25,
        )
        m = stats["metrics"]
        self.assertAlmostEqual(m["vegetation_loss_km2"], 0.25)
        self.assertAlmostEqual(m["agricultural_loss_km2"], 0.25)
        self.assertAlmostEqual(m["urban_expansion_km2"], 0.50)
        self.assertAlmostEqual(m["water_loss_km2"], 0.25)
        self.assertAlmostEqual(m["bare_ground_changes_km2"], 0.25)
        # Sum of individual categories is 1.50 km^2, but only 3 unique pixels changed (0.75 km^2).
        self.assertAlmostEqual(m["changed_area_km2"], 0.75)

    # ------------------------------------------------------------------
    # Core Test 3: Polygon-based geographical analysis
    # ------------------------------------------------------------------
    def test_polygon_based_analysis(self) -> None:
        payload = {
            "location": "Madhurawada Polygon",
            "latitude": 17.82,
            "longitude": 83.35,
            "start_year": 2019,
            "end_year": 2026,
            "radius_km": 1.0,
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [
                        [83.34, 17.81],
                        [83.36, 17.81],
                        [83.36, 17.83],
                        [83.34, 17.83],
                        [83.34, 17.81],
                    ]
                ],
            },
        }
        res = self.client.post("/api/analyze", json=payload)
        self.assertEqual(res.status_code, 202)
        aid = res.json()["analysis_id"]
        self.created_ids.append(aid)

        self._wait_for_completion(aid)
        results = self.client.get(f"/api/results/{aid}").json()
        self.assertEqual(results["mode"], "simulated")
        self.assertGreater(results["metrics"]["valid_analyzed_area_km2"], 0.0)
        self.assertGreater(results["metrics"]["changed_area_km2"], 0.0)

    # ------------------------------------------------------------------
    # Core Test 4: Complete simulated analysis workflow + extra checks
    # ------------------------------------------------------------------
    def test_complete_simulated_workflow_and_endpoints(self) -> None:
        # Health, regions, dates
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["mode"], "simulated")

        regions = self.client.get("/api/regions")
        self.assertEqual(regions.status_code, 200)
        names = {r["name"] for r in regions.json()["regions"]}
        self.assertTrue({"Visakhapatnam", "Madhurawada", "Rushikonda"}.issubset(names))

        dates = self.client.get("/api/dates")
        self.assertEqual(dates.status_code, 200)
        self.assertEqual(dates.json()["years"], list(range(2019, 2027)))

        # Create analysis
        res = self.client.post(
            "/api/analyze",
            json={
                "location": "Madhurawada",
                "latitude": 17.82,
                "longitude": 83.35,
                "start_year": 2019,
                "end_year": 2026,
                "radius_km": 1.0,
                "geometry": None,
                "force_refresh": True,
            },
        )
        self.assertEqual(res.status_code, 202)
        aid = res.json()["analysis_id"]
        self.created_ids.append(aid)

        self._wait_for_completion(aid)

        # Results
        results_res = self.client.get(f"/api/results/{aid}")
        self.assertEqual(results_res.status_code, 200)
        results_data = results_res.json()
        self.assertEqual(results_data["mode"], "simulated")
        self.assertIn("transformation_matrix", results_data)
        self.assertIn("land_cover_distribution", results_data)

        # Layers & transparent PNG verification
        layers_res = self.client.get(f"/api/layers/{aid}")
        self.assertEqual(layers_res.status_code, 200)
        layers = layers_res.json()["layers"]
        self.assertGreaterEqual(len(layers), 11)

        overlay_res = self.client.get(layers["urban_expansion"]["url"])
        self.assertEqual(overlay_res.status_code, 200)
        img = Image.open(io.BytesIO(overlay_res.content))
        self.assertEqual(img.mode, "RGBA")
        alpha = np.array(img)[:, :, 3]
        self.assertTrue((alpha == 0).any(), "Overlay PNG must contain transparent pixels")

        # Pixel inspection (valid and out-of-bounds)
        px_res = self.client.get(f"/api/pixel/{aid}", params={"lat": 17.82, "lon": 83.35})
        self.assertEqual(px_res.status_code, 200)
        self.assertIn("spectral_indices", px_res.json())

        oob_res = self.client.get(f"/api/pixel/{aid}", params={"lat": 0.0, "lon": 0.0})
        self.assertEqual(oob_res.status_code, 422)

        # Hotspots
        hs_res = self.client.get(f"/api/hotspots/{aid}")
        self.assertEqual(hs_res.status_code, 200)
        self.assertGreater(len(hs_res.json()["hotspots"]), 0)

        # Validation pending
        val_res = self.client.get(f"/api/validation/{aid}")
        self.assertEqual(val_res.status_code, 200)
        self.assertEqual(val_res.json()["status"], "pending")

        # Local chat
        chat_res = self.client.post(
            "/api/chat",
            json={"analysis_id": aid, "message": "How much vegetation was lost?"},
        )
        self.assertEqual(chat_res.status_code, 200)
        self.assertIn("simulated", chat_res.json()["answer"].lower())

        # PDF report
        pdf_res = self.client.get(f"/api/report/{aid}")
        self.assertEqual(pdf_res.status_code, 200)
        self.assertEqual(pdf_res.headers["content-type"], "application/pdf")
        self.assertTrue(pdf_res.content.startswith(b"%PDF-"))

        # Unknown ID & unsafe output path
        self.assertEqual(self.client.get("/api/status/nonexistent99").status_code, 404)
        self.assertEqual(self.client.get(f"/outputs/{aid}/status.json").status_code, 404)
        self.assertEqual(self.client.get(f"/outputs/{aid}/../.env").status_code, 404)

        # Retrieval after simulated backend restart (new TestClient reading from disk)
        fresh_client = TestClient(main.app)
        self.assertEqual(fresh_client.get(f"/api/results/{aid}").status_code, 200)
        self.assertTrue((DATA_DIR / aid / "pixels.npz").exists())
        self.assertTrue((DATA_DIR / aid / "labels.csv").exists())
        self.assertTrue((DATA_DIR / aid / "grid.json").exists())

    def test_incomplete_analysis_and_capacity_limit(self) -> None:
        # Simulate an active processing job on disk
        fake_id = "procjob0001"
        self.created_ids.append(fake_id)
        fake_dir = DATA_DIR / fake_id
        fake_dir.mkdir(parents=True, exist_ok=True)
        (fake_dir / "status.json").write_text(
            json.dumps({
                "analysis_id": fake_id,
                "status": "processing",
                "stage": "queued",
                "progress": 0,
                "mode": "simulated",
            }),
            encoding="utf-8",
        )
        self.assertEqual(self.client.get(f"/api/results/{fake_id}").status_code, 409)

        # Capacity limit (429)
        with main._jobs_lock:
            main._active_jobs.update({"j1", "j2", "j3", "j4"})
        try:
            res = self.client.post(
                "/api/analyze",
                json={
                    "location": "Madhurawada",
                    "latitude": 17.82,
                    "longitude": 83.35,
                    "start_year": 2019,
                    "end_year": 2026,
                    "radius_km": 1.0,
                },
            )
            self.assertEqual(res.status_code, 429)
        finally:
            with main._jobs_lock:
                for k in ("j1", "j2", "j3", "j4"):
                    main._active_jobs.discard(k)


if __name__ == "__main__":
    unittest.main(verbosity=2)
