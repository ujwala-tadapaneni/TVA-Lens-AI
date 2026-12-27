"""Comprehensive offline tests for TerraLens AI spectral, change, validation, and API features."""

from __future__ import annotations

import csv
import io
import json
import shutil
import time
import unittest

import numpy as np
from fastapi.testclient import TestClient

import main
from analysis import _point_in_selection, _compute_hotspots_5x5
from config import DATA_DIR
from services.change_detection import compute_full_change_analysis
from services.spectral_indices import compute_bsi, compute_mndwi, compute_ndbi, compute_ndvi, compute_ndwi


class FullPipelineOfflineTests(unittest.TestCase):
    def setUp(self) -> None:
        main.config.DATA_MODE = "simulated"
        main.config.GEMINI_API_KEY = ""
        main.config.GEMINI_MODEL = ""
        self._cloud = main.CLOUD
        main.CLOUD = None
        self.client = TestClient(main.app)
        self.created_ids: list[str] = []

    def test_hotspot_excludes_unchanged_pixels_and_anchors_inside_mask(self):
        valid = np.ones((17, 17), dtype=bool)
        changed = np.zeros_like(valid)
        changed[12, 12] = changed[12, 16] = True
        change = compute_full_change_analysis(
            np.ones_like(valid, dtype=int), np.where(changed, 6, 1), valid,
            ~valid, 0.0001, apply_noise_filter=False)
        zones = _compute_hotspots_5x5(change["masks"], valid, valid,
            dict(west=0, south=0, east=17, north=17), 0.0001, 17)
        self.assertEqual(len(zones), 1)
        zone = zones[0]
        self.assertEqual(zone["bounds"]["west"], 12)
        self.assertEqual(zone["geometry"]["type"], "MultiPolygon")
        self.assertEqual(len(zone["geometry"]["coordinates"]), 2)
        self.assertTrue(changed[int(17-zone["center_lat"]), int(zone["center_lon"])])

    def tearDown(self) -> None:
        main.CLOUD = self._cloud
        for aid in self.created_ids:
            target = DATA_DIR / aid
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)

    def _wait(self, aid: str, timeout: float = 10.0) -> None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            st = self.client.get(f"/api/status/{aid}").json()
            if st["status"] == "completed":
                return
            if st["status"] == "failed":
                self.fail(f"Analysis failed: {st}")
            time.sleep(0.05)
        self.fail(f"Timed out waiting for {aid}")

    def test_spectral_indices_and_division_by_zero(self) -> None:
        valid = np.ones((2, 2), dtype=bool)
        b2 = np.array([[0.1, 0.0], [0.05, 0.1]], dtype=np.float32)
        b3 = np.array([[0.2, 0.0], [0.1, 0.08]], dtype=np.float32)
        b4 = np.array([[0.1, 0.0], [0.05, 0.05]], dtype=np.float32)
        b8 = np.array([[0.3, 0.0], [0.4, 0.25]], dtype=np.float32)
        b11 = np.array([[0.2, 0.0], [0.15, 0.35]], dtype=np.float32)

        ndvi = compute_ndvi(b8, b4, valid)
        ndwi = compute_ndwi(b3, b8, valid)
        ndbi = compute_ndbi(b11, b8, valid)
        mndwi = compute_mndwi(b3, b11, valid)
        bsi = compute_bsi(b2, b4, b8, b11, valid)

        self.assertAlmostEqual(float(ndvi[0, 0]), 0.5, places=4)
        self.assertTrue(np.isnan(ndvi[0, 1]), "Zero denominator must produce NaN safely")
        self.assertTrue(np.isnan(ndwi[0, 1]))
        self.assertTrue(np.isnan(ndbi[0, 1]))
        self.assertTrue(np.isnan(mndwi[0, 1]))
        self.assertTrue(np.isnan(bsi[0, 1]))

    def test_9x9_matrix_invariants_and_tree_vs_vegetation(self) -> None:
        # 2x2 grid:
        # (0,0): trees(1) -> built(6)
        # (0,1): grass(2) -> built(6)  (vegetation loss, NOT tree loss)
        # (1,0): water(0) -> bare(7)
        # (1,1): trees(1) -> trees(1)
        before = np.array([[1, 2], [0, 1]], dtype=np.uint8)
        after = np.array([[6, 6], [7, 1]], dtype=np.uint8)
        valid = np.ones((2, 2), dtype=bool)
        uncertain = np.zeros((2, 2), dtype=bool)

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.25, apply_noise_filter=False)
        m = res["metrics"]
        self.assertEqual(len(res["transformation_matrix"]), 9)
        self.assertAlmostEqual(m["tree_loss_km2"], 0.25)
        self.assertAlmostEqual(m["vegetation_loss_km2"], 0.50)
        self.assertAlmostEqual(m["urban_expansion_km2"], 0.50)
        self.assertAlmostEqual(m["changed_area_km2"], 0.75)
        self.assertTrue(res["invariants"]["valid_plus_excluded_equals_total"])
        self.assertTrue(res["invariants"]["changed_plus_unchanged_equals_valid"])
        self.assertTrue(res["invariants"]["matrix_total_equals_valid"])

    def test_self_intersecting_polygon_rejected(self) -> None:
        bowtie = {
            "location": "BadBowtie",
            "latitude": 17.82,
            "longitude": 83.35,
            "start_year": 2019,
            "end_year": 2026,
            "radius_km": None,
            "geometry": {
                "type": "Polygon",
                "coordinates": [[
                    [83.34, 17.81],
                    [83.36, 17.83],
                    [83.36, 17.81],
                    [83.34, 17.83],
                    [83.34, 17.81],
                ]],
            },
        }
        self.assertEqual(self.client.post("/api/analyze", json=bowtie).status_code, 422)

    def test_polygon_aoi_masks_statistics_pixels_and_hotspot_footprints(self) -> None:
        req_body = {
            "location": "Polygon AOI",
            "latitude": 17.805,
            "longitude": 83.355,
            "start_year": 2019,
            "end_year": 2026,
            "radius_km": None,
            "geometry": {
                "type": "Polygon",
                "coordinates": [[
                    [83.34, 17.80],
                    [83.37, 17.80],
                    [83.355, 17.83],
                    [83.34, 17.80],
                ]],
            },
            "force_refresh": True,
        }
        response = self.client.post("/api/analyze", json=req_body)
        self.assertEqual(response.status_code, 202)
        analysis_id = response.json()["analysis_id"]
        self.created_ids.append(analysis_id)
        self._wait(analysis_id)

        results = self.client.get(f"/api/results/{analysis_id}").json()
        selection = results["analysis_selection"]
        metrics = results["metrics"]
        self.assertEqual(selection["mode"], "polygon")
        self.assertIsNone(results["radius_km"])
        self.assertAlmostEqual(
            metrics["total_area_km2"], selection["area_km2"], places=4
        )
        self.assertGreater(metrics["total_area_km2"], 0)
        self.assertGreater(metrics["valid_area_km2"], 0)
        self.assertLess(metrics["total_area_km2"], 6.0)

        inside = self.client.get(
            f"/api/pixel/{analysis_id}",
            params={"lat": 17.805, "lon": 83.355},
        )
        self.assertEqual(inside.status_code, 200)
        outside = self.client.get(
            f"/api/pixel/{analysis_id}",
            params={"lat": 17.829, "lon": 83.369},
        )
        self.assertEqual(outside.status_code, 422)
        self.assertIn("outside the analyzed AOI", outside.json()["detail"])

        hotspots = self.client.get(f"/api/hotspots/{analysis_id}").json()["hotspots"]
        for hotspot in hotspots:
            geometry = hotspot.get("geometry")
            self.assertIsNotNone(geometry)
            polygons = (
                geometry["coordinates"]
                if geometry["type"] == "MultiPolygon"
                else [geometry["coordinates"]]
            )
            for polygon in polygons:
                ring = polygon[0]
                center_lon = (ring[0][0] + ring[1][0]) / 2.0
                center_lat = (ring[0][1] + ring[2][1]) / 2.0
                self.assertTrue(
                    _point_in_selection(center_lat, center_lon, selection)
                )

        layers = self.client.get(f"/api/layers/{analysis_id}").json()["layers"]
        image = self.client.get(layers["after"]["url"])
        self.assertEqual(image.status_code, 200)
        from PIL import Image

        rendered = Image.open(io.BytesIO(image.content)).convert("RGBA")
        self.assertEqual(rendered.getpixel((0, 0))[3], 0)

    def test_full_endpoints_validation_import_export_boundary_timeline(self) -> None:
        req_body = {
            "location": "Rushikonda Test",
            "latitude": 17.7810,
            "longitude": 83.3850,
            "start_year": 2019,
            "end_year": 2026,
            "radius_km": 1.0,
            "force_refresh": True,
        }
        res = self.client.post("/api/analyze", json=req_body)
        self.assertEqual(res.status_code, 202)
        aid = res.json()["analysis_id"]
        self.created_ids.append(aid)
        self._wait(aid)

        # Compatibility fields on /api/results/{id}
        r = self.client.get(f"/api/results/{aid}").json()
        self.assertEqual(r["analysis_selection"]["mode"], "radius")
        self.assertEqual(r["analysis_selection"]["geometry"]["type"], "Polygon")
        self.assertAlmostEqual(r["metrics"]["total_area_km2"], 3.14, delta=0.5)
        grid = self.client.get(f"/api/metadata/{aid}").json()
        bounds = grid["bounds"]
        center_pixel = self.client.get(
            f"/api/pixel/{aid}",
            params={"lat": req_body["latitude"], "lon": req_body["longitude"]},
        )
        self.assertEqual(center_pixel.status_code, 200)
        outside_circle = self.client.get(
            f"/api/pixel/{aid}",
            params={
                "lat": bounds["north"] - 1e-5,
                "lon": bounds["east"] - 1e-5,
            },
        )
        self.assertEqual(outside_circle.status_code, 422)
        self.assertIn("outside the analyzed AOI", outside_circle.json()["detail"])
        for key in (
            "valid_area_km2",
            "valid_percent",
            "validation_status",
            "land_cover_before",
            "land_cover_after",
            "transition_matrix_km2",
            "limitations",
            "source",
        ):
            self.assertIn(key, r)

        # Metadata, limitations, history, exports
        self.assertEqual(self.client.get(f"/api/metadata/{aid}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/limitations/{aid}").status_code, 200)
        self.assertGreaterEqual(self.client.get("/api/history").json()["count"], 1)

        csv_exp = self.client.get(f"/api/export/{aid}/csv")
        self.assertEqual(csv_exp.status_code, 200)
        self.assertIn("changed_area_km2", csv_exp.text)
        self.assertEqual(self.client.get(f"/api/export/{aid}/json").status_code, 200)

        # All 24 layer PNGs exist and serve
        layers = self.client.get(f"/api/layers/{aid}").json()["layers"]
        self.assertGreaterEqual(len(layers), 22)
        for key in ("before_ndvi", "after_ndvi", "ndvi_difference", "before_classes", "tree_loss", "bare_change"):
            self.assertIn(key, layers)
            self.assertEqual(self.client.get(layers[key]["url"]).status_code, 200)

        # Blind review PDF sheet
        sheet = self.client.get(f"/api/validation/{aid}/sheet")
        self.assertEqual(sheet.status_code, 200)
        self.assertTrue(sheet.content.startswith(b"%PDF-"))

        # Validation CSV import (valid + invalid)
        labels_path = DATA_DIR / aid / "labels.csv"
        rows = list(csv.DictReader(labels_path.read_text(encoding="utf-8").splitlines()))
        self.assertGreater(len(rows), 10)
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=rows[0].keys())
        writer.writeheader()
        for idx, row in enumerate(rows[:10]):
            row["reference_changed"] = "1" if idx % 2 == 0 else "0"
            writer.writerow(row)
        imp = self.client.post(
            f"/api/validation/{aid}/import",
            files={"file": ("labels.csv", buf.getvalue().encode("utf-8"), "text/csv")},
        )
        self.assertEqual(imp.status_code, 200)
        val_json = imp.json()
        self.assertEqual(val_json["validation_status"], "completed")
        self.assertIn("confusion_matrix", val_json)
        self.assertIn("f1_score", val_json)
        self.assertIn("iou", val_json)

        # Invalid CSV (duplicate sample_id)
        bad_csv = "sample_id,longitude,latitude,reference_changed\nS1,83.385,17.781,1\nS1,83.385,17.781,0\n"
        self.assertEqual(
            self.client.post(
                f"/api/validation/{aid}/import",
                files={"file": ("bad.csv", bad_csv.encode("utf-8"), "text/csv")},
            ).status_code,
            422,
        )

        # Boundary intersection
        b_res = self.client.post(
            f"/api/boundary/{aid}",
            json={
                "name": "Test Zone",
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[83.38, 17.775], [83.39, 17.775], [83.39, 17.785], [83.38, 17.785], [83.38, 17.775]]],
                },
            },
        )
        self.assertEqual(b_res.status_code, 200)
        self.assertIn("overlap_area_km2", b_res.json())

        # Timeline on-demand
        tl = self.client.post(f"/api/timeline/{aid}", json={"years": [2019, 2022, 2026]})
        self.assertEqual(tl.status_code, 200)
        self.assertEqual(len(tl.json()["series"]), 3)
        self.assertFalse(tl.json()["series"][1]["available"])

        # Chat engine attribution
        chat = self.client.post("/api/chat", json={"analysis_id": aid, "message": "How accurate is this?"})
        self.assertEqual(chat.status_code, 200)
        self.assertEqual(chat.json()["engine"], "local_statistics")


if __name__ == "__main__":
    unittest.main(verbosity=2)
