"""Tests for multi-user account service (local SQLite fallback & FastAPI endpoints)."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

os.environ.setdefault("DATA_MODE", "simulated")
os.environ.setdefault("STORAGE_MODE", "local")

from fastapi import HTTPException
from fastapi.testclient import TestClient

import config
from services import account_service


class AccountServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._orig_db = account_service.ACCOUNT_DB_PATH
        account_service.ACCOUNT_DB_PATH = Path(self._tmpdir.name) / "account.db"

    def tearDown(self) -> None:
        account_service.ACCOUNT_DB_PATH = self._orig_db
        self._tmpdir.cleanup()

    def test_profile_and_preferences_isolation(self) -> None:
        a = account_service.update_profile(
            None, "user-a", {"full_name": "Alice", "organization": "Lab A"}
        )
        b = account_service.get_profile(None, "user-b")
        self.assertEqual(a["full_name"], "Alice")
        self.assertEqual(a["organization"], "Lab A")
        self.assertEqual(b["full_name"], "")

        prefs_a = account_service.update_preferences(
            None,
            "user-a",
            {
                "default_location": "Hyderabad",
                "default_radius": 1.5,
                "preferred_measurement_unit": "ha",
                "overlay_opacity": 60,
            },
        )
        prefs_b = account_service.get_preferences(None, "user-b")
        self.assertEqual(prefs_a["default_location"], "Hyderabad")
        self.assertEqual(prefs_a["preferred_measurement_unit"], "ha")
        self.assertEqual(prefs_b["default_location"], "Visakhapatnam")

    def test_saved_locations_crud_and_ownership(self) -> None:
        loc = account_service.create_saved_location(
            None,
            "user-a",
            {
                "location_name": "Madhurawada",
                "custom_name": "North Corridor",
                "latitude": 17.82,
                "longitude": 83.35,
                "selection_type": "radius",
                "radius_km": 1.0,
                "notes": "Quarterly check",
            },
        )
        self.assertEqual(loc["custom_name"], "North Corridor")
        self.assertEqual(len(account_service.list_saved_locations(None, "user-a")), 1)
        self.assertEqual(len(account_service.list_saved_locations(None, "user-b")), 0)

        with self.assertRaises(HTTPException) as ctx:
            account_service.update_saved_location(None, "user-b", loc["id"], {"custom_name": "Hijack"})
        self.assertEqual(ctx.exception.status_code, 404)

        updated = account_service.update_saved_location(
            None, "user-a", loc["id"], {"custom_name": "North Corridor v2"}
        )
        self.assertEqual(updated["custom_name"], "North Corridor v2")

        with self.assertRaises(HTTPException) as del_ctx:
            account_service.delete_saved_location(None, "user-b", loc["id"])
        self.assertEqual(del_ctx.exception.status_code, 404)

        account_service.delete_saved_location(None, "user-a", loc["id"])
        self.assertEqual(len(account_service.list_saved_locations(None, "user-a")), 0)

    def test_account_api_endpoints(self) -> None:
        import main

        client = TestClient(main.app)
        res = client.get("/api/account/profile")
        self.assertEqual(res.status_code, 200)

        upd = client.put("/api/account/profile", json={"full_name": "Test User"})
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["full_name"], "Test User")

        prefs = client.put(
            "/api/account/preferences",
            json={"default_radius": 2.0, "overlay_opacity": 50},
        )
        self.assertEqual(prefs.status_code, 200)
        self.assertEqual(prefs.json()["default_radius"], 2.0)

        created = client.post(
            "/api/account/saved-locations",
            json={
                "location_name": "Rushikonda",
                "custom_name": "Coastline Watch",
                "latitude": 17.78,
                "longitude": 83.38,
                "selection_type": "radius",
                "radius_km": 1.0,
            },
        )
        self.assertEqual(created.status_code, 201)
        loc_id = created.json()["id"]

        listed = client.get("/api/account/saved-locations")
        self.assertEqual(listed.status_code, 200)
        self.assertGreaterEqual(listed.json()["count"], 1)

        summary = client.get("/api/account/summary")
        self.assertEqual(summary.status_code, 200)
        self.assertIn("total_analyses", summary.json())
        self.assertGreaterEqual(summary.json()["saved_locations_count"], 1)

        deleted = client.delete(f"/api/account/saved-locations/{loc_id}")
        self.assertEqual(deleted.status_code, 200)

    def test_storage_mode_local_keeps_data_dir(self) -> None:
        self.assertTrue(config.DATA_DIR.exists())


if __name__ == "__main__":
    unittest.main()
