"""Comprehensive automated tests for Mission 11 scientific & validation fixes."""

from __future__ import annotations

import csv
import io
import json
import os
import shutil
import time
import unittest

import numpy as np
from fastapi.testclient import TestClient

os.environ.setdefault("STORAGE_MODE", "local")

import config
import main
from config import DATA_DIR
from services.change_detection import compute_full_change_analysis
from services.validation_service import (
    evaluate_reference_csv,
    generate_validation_samples_csv,
)


class Mission11ScientificTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(main.app)
        self.created_ids: list[str] = []

    def tearDown(self) -> None:
        for aid in self.created_ids:
            target = DATA_DIR / aid
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)

    def _wait(self, aid: str, timeout: float = 15.0) -> None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            st = self.client.get(f"/api/status/{aid}").json()
            if st["status"] == "completed":
                return
            if st["status"] == "failed":
                self.fail(f"Analysis failed: {st}")
            time.sleep(0.05)
        self.fail(f"Timed out waiting for {aid}")

    def test_identical_arrays_produce_zero_change(self) -> None:
        before = np.full((6, 6), 1, dtype=np.uint8)
        after = before.copy()
        valid = np.ones((6, 6), dtype=bool)
        uncertain = np.zeros((6, 6), dtype=bool)

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.01)
        m = res["metrics"]
        self.assertEqual(m["data_status"], "no_detected_change")
        self.assertEqual(m["changed_area_km2"], 0.0)
        self.assertEqual(m["changed_area_m2"], 0.0)
        self.assertEqual(m["changed_area_pct"], 0.0)
        self.assertAlmostEqual(m["unchanged_area_km2"], 0.36)

    def test_grass_to_shrub_detected_in_overall_change(self) -> None:
        # Previously missed because grass->shrub stayed inside the vegetation super-group!
        before = np.full((4, 4), 2, dtype=np.uint8)  # grass
        after = before.copy()
        after[1:3, 1:3] = 5  # shrub_and_scrub (2x2 coherent patch)
        valid = np.ones((4, 4), dtype=bool)
        uncertain = np.zeros((4, 4), dtype=bool)

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.01, apply_noise_filter=True)
        m = res["metrics"]
        self.assertEqual(res["invariants"]["retained_changed_pixels"], 4)
        self.assertAlmostEqual(m["changed_area_km2"], 0.04)
        self.assertAlmostEqual(m["changed_area_m2"], 40000.0)
        self.assertAlmostEqual(m["changed_area_pct"], 25.0)
        self.assertEqual(m["vegetation_loss_km2"], 0.0)
        self.assertEqual(res["transition_matrix_pixels"]["grass"]["shrub_and_scrub"], 4)

    def test_tree_to_built_no_double_counting(self) -> None:
        before = np.full((4, 4), 1, dtype=np.uint8)  # trees
        after = before.copy()
        after[0:2, 0:2] = 6  # built
        valid = np.ones((4, 4), dtype=bool)
        uncertain = np.zeros((4, 4), dtype=bool)

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.02, apply_noise_filter=True)
        m = res["metrics"]
        self.assertAlmostEqual(m["tree_loss_km2"], 0.08)
        self.assertAlmostEqual(m["vegetation_loss_km2"], 0.08)
        self.assertAlmostEqual(m["urban_expansion_km2"], 0.08)
        self.assertAlmostEqual(m["changed_area_km2"], 0.08)

    def test_uncertain_pixels_excluded_from_changed_and_unchanged(self) -> None:
        before = np.full((4, 4), 1, dtype=np.uint8)
        after = before.copy()
        after[0:2, 0:2] = 6
        valid = np.ones((4, 4), dtype=bool)
        uncertain = np.zeros((4, 4), dtype=bool)
        uncertain[0, 0] = True  # changed pixel marked uncertain
        uncertain[3, 3] = True  # unchanged pixel marked uncertain

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.01, apply_noise_filter=True)
        inv = res["invariants"]
        self.assertEqual(inv["valid_pixels"], 16)
        self.assertEqual(inv["uncertain_pixels"], 2)
        self.assertEqual(inv["confident_pixels"], 14)
        self.assertEqual(inv["retained_changed_pixels"], 3)
        self.assertEqual(inv["unchanged_pixels"], 11)
        self.assertTrue(inv["confident_plus_uncertain_equals_valid"])
        self.assertTrue(inv["changed_plus_unchanged_equals_confident"])
        self.assertTrue(inv["matrix_total_equals_valid"])

    def test_completely_cloudy_returns_insufficient_data(self) -> None:
        before = np.full((4, 4), 1, dtype=np.uint8)
        after = np.full((4, 4), 6, dtype=np.uint8)
        valid = np.zeros((4, 4), dtype=bool)
        uncertain = np.zeros((4, 4), dtype=bool)

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.01)
        m = res["metrics"]
        self.assertEqual(m["data_status"], "insufficient_data")
        self.assertIsNone(m["changed_area_pct"])
        self.assertEqual(m["valid_area_km2"], 0.0)

    def test_spatial_noise_filter_removes_isolated_pixel(self) -> None:
        before = np.full((5, 5), 1, dtype=np.uint8)
        after = before.copy()
        after[0, 0] = 6  # isolated speckle
        after[2:4, 2:4] = 6  # 2x2 coherent patch
        valid = np.ones((5, 5), dtype=bool)
        uncertain = np.zeros((5, 5), dtype=bool)

        res = compute_full_change_analysis(before, after, valid, uncertain, pixel_area_km2=0.01, apply_noise_filter=True)
        inv = res["invariants"]
        self.assertEqual(inv["raw_changed_pixels"], 5)
        self.assertEqual(inv["filtered_out_pixels"], 1)
        self.assertEqual(inv["retained_changed_pixels"], 4)

    def test_validation_sampling_excludes_uncertain_and_handles_zero_denom(self) -> None:
        aid = "m11valtest01"
        self.created_ids.append(aid)
        adir = DATA_DIR / aid
        adir.mkdir(parents=True, exist_ok=True)
        size = 4
        before = np.full((size, size), 1, dtype=np.uint8)
        after = before.copy()
        after[0:2, 0:2] = 6
        valid = np.ones((size, size), dtype=bool)
        uncertain = np.zeros((size, size), dtype=bool)
        uncertain[3, 3] = True
        confident = valid & ~uncertain
        changed = confident & (before != after)
        bounds = {"west": 83.34, "south": 17.81, "east": 83.36, "north": 17.83}

        csv_path = generate_validation_samples_csv(
            aid, before, after, valid, bounds, target_samples=16, changed_mask=changed, confident_mask=confident
        )
        rows = list(csv.DictReader(csv_path.read_text(encoding="utf-8").splitlines()))
        # Pixel (3,3) is uncertain so it must NOT be sampled.
        sampled_rc = {(int(r["row"]), int(r["column"])) for r in rows}
        self.assertNotIn((3, 3), sampled_rc)
        self.assertEqual(len(rows), 15)

        # Save minimal grid/pixels to test scoring with all-unchanged reference labels (zero TP+FP / TP+FN)
        (adir / "grid.json").write_text(json.dumps({"grid_size": size, "bounds": bounds}), encoding="utf-8")
        np.savez_compressed(adir / "pixels.npz", changed=changed, valid=valid, uncertain=uncertain)
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=rows[0].keys())
        writer.writeheader()
        labeled_any = False
        for r in rows:
            if (int(r["row"]), int(r["column"])) == (2, 2):
                r["reference_changed"] = "0"
                writer.writerow(r)
                labeled_any = True
                break
        self.assertTrue(labeled_any)
        scored = evaluate_reference_csv(aid, buf.getvalue(), mode="simulated")
        self.assertEqual(scored["validation_status"], "completed")
        self.assertIsNone(scored["precision"])
        self.assertIsNone(scored["recall"])
        self.assertIsNone(scored["f1_score"])
        self.assertIsNone(scored["iou"])

    def test_validation_template_samples_and_interactive_submit(self) -> None:
        orig_mode = config.DATA_MODE
        config.DATA_MODE = "simulated"
        try:
            res = self.client.post(
                "/api/analyze",
                json={
                    "location": "Madhurawada M11",
                    "latitude": 17.82,
                    "longitude": 83.35,
                    "start_year": 2019,
                    "end_year": 2026,
                    "radius_km": 1.0,
                    "force_refresh": True,
                },
            )
            self.assertEqual(res.status_code, 202)
            aid = res.json()["analysis_id"]
            self.created_ids.append(aid)
            self._wait(aid)

            # Automatic data quality returned on pending validation
            val_pending = self.client.get(f"/api/validation/{aid}").json()
            self.assertEqual(val_pending["validation_status"], "pending")
            self.assertIsNotNone(val_pending["data_quality"])
            self.assertTrue(val_pending["data_quality"]["area_invariants_ok"])

            # Template CSV download
            tpl = self.client.get(f"/api/validation/{aid}/template")
            self.assertEqual(tpl.status_code, 200)
            self.assertIn("sample_id", tpl.text)

            # Blind samples endpoint leaks no predictions
            samples_resp = self.client.get(f"/api/validation/{aid}/samples").json()
            self.assertGreater(samples_resp["count"], 0)
            first = samples_resp["samples"][0]
            self.assertNotIn("pred_changed", first)
            self.assertNotIn("before_class", first)

            # Interactive review submission
            reviews = [
                {"sample_id": s["sample_id"], "reference_changed": "1" if idx % 2 == 0 else "0", "review_notes": "ok"}
                for idx, s in enumerate(samples_resp["samples"][:6])
            ]
            sub = self.client.post(f"/api/validation/{aid}/submit", json={"reviews": reviews})
            self.assertEqual(sub.status_code, 200)
            self.assertEqual(sub.json()["validation_status"], "completed")
            self.assertEqual(sub.json()["evaluated_samples"], 6)

            # A blank replacement must not erase either saved labels or scores.
            blank = [dict(review, reference_changed="") for review in reviews]
            rejected = self.client.post(f"/api/validation/{aid}/submit", json={"reviews": blank})
            self.assertEqual(rejected.status_code, 422)
            current = self.client.get(f"/api/validation/{aid}/samples").json()["samples"]
            self.assertEqual(current[0]["reference_changed"], "1")
            self.assertEqual(self.client.get(f"/api/validation/{aid}").json()["evaluated_samples"], 6)
        finally:
            config.DATA_MODE = orig_mode


if __name__ == "__main__":
    unittest.main(verbosity=2)
