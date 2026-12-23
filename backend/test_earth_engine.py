"""Offline unit tests for Google Earth Engine service and diagnostic endpoints."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

import config
import main
from services import earth_engine_service as ee_service


class _FakeValue:
    def __init__(self, value):
        self._value = value

    def getInfo(self):
        return self._value


class _FakeImage:
    def __init__(self, bands, img_id="IMG_1", time_start=1546300800000, cloud_pct=5.2, valid_count=100):
        self._bands = bands
        self._id = img_id
        self._time_start = time_start
        self._cloud_pct = cloud_pct
        self._valid_count = valid_count

    def get(self, key):
        return {
            "system:index": self._id,
            "system:time_start": self._time_start,
            "CLOUDY_PIXEL_PERCENTAGE": self._cloud_pct,
        }.get(key)

    def bandNames(self):
        return self._bands

    def select(self, _band):
        return self

    def reduceRegion(self, **_kwargs):
        return _FakeValue({"label": self._valid_count})


class _FakeCollection:
    def __init__(self, count, bands, valid_count=120):
        self._count = count
        self._bands = bands
        self._valid_count = valid_count

    def filterBounds(self, _region):
        return self

    def filterDate(self, _start, _end):
        return self

    def size(self):
        return _FakeValue(self._count)

    def first(self):
        return _FakeImage(self._bands, valid_count=self._valid_count)


class _FakeEE:
    def __init__(
        self,
        init_exc=None,
        num_result=42,
        s2_count=5,
        dw_count=5,
        s2_bands=None,
        dw_bands=None,
    ):
        self._init_exc = init_exc
        self._num_result = num_result
        self._s2_count = s2_count
        self._dw_count = dw_count
        self._s2_bands = s2_bands if s2_bands is not None else list(ee_service.SENTINEL2_REQUIRED_BANDS)
        self._dw_bands = dw_bands if dw_bands is not None else list(ee_service.DYNAMIC_WORLD_REQUIRED_BANDS)
        self.Geometry = SimpleNamespace(Point=lambda coords: SimpleNamespace(buffer=lambda r: ("buf", coords, r)))
        self.Reducer = SimpleNamespace(count=lambda: "count")

    def Initialize(self, project=None, credentials=None, **_kwargs):
        if self._init_exc:
            raise self._init_exc

    def Number(self, _n):
        return _FakeValue(self._num_result)

    def Dictionary(self, mapping):
        return _FakeValue(mapping)

    def ImageCollection(self, cid):
        if cid == ee_service.SENTINEL2_COLLECTION:
            return _FakeCollection(self._s2_count, self._s2_bands)
        return _FakeCollection(self._dw_count, self._dw_bands)


class EarthEngineServiceOfflineTests(unittest.TestCase):
    """Offline mocked unit tests (do not require live Earth Engine credentials)."""

    def setUp(self) -> None:
        ee_service.reset_state()
        main._last_ee_test_ts = 0.0
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        ee_service.reset_state()

    def test_config_parsers(self) -> None:
        self.assertTrue(config.parse_bool("true"))
        self.assertFalse(config.parse_bool("0"))
        self.assertEqual(config.parse_positive_int("45", 60, "T"), 45)
        self.assertEqual(config.parse_data_mode("earthengine"), "earthengine")
        with self.assertRaises(ValueError):
            config.parse_bool("maybe")
        with self.assertRaises(ValueError):
            config.parse_positive_int("0", 60, "T")
        with self.assertRaises(ValueError):
            config.parse_data_mode("invalid")

    def test_missing_project_configuration(self) -> None:
        status = ee_service.initialize_earth_engine(project_id="")
        self.assertFalse(status["configured"])
        self.assertFalse(status["initialized"])
        self.assertEqual(status["status"], "unconfigured")
        self.assertEqual(status["error"]["category"], "missing_project")

    def test_successful_initialization_and_arithmetic_check(self) -> None:
        fake = _FakeEE(num_result=42)
        res = ee_service.check_earth_engine_access(project_id="demo-proj", ee_module=fake)
        self.assertTrue(res["initialized"])
        self.assertTrue(res["authenticated"])
        self.assertTrue(res["connected"])
        self.assertEqual(res["status"], "ready")
        self.assertTrue(res["arithmetic_test"]["passed"])
        self.assertEqual(res["arithmetic_test"]["actual"], 42)

    def test_missing_credentials_error(self) -> None:
        fake = _FakeEE(init_exc=Exception("Please authorize access to your Earth Engine account"))
        res = ee_service.initialize_earth_engine(project_id="demo-proj", ee_module=fake)
        self.assertFalse(res["initialized"])
        self.assertFalse(res["authenticated"])
        self.assertEqual(res["error"]["category"], "missing_auth")

    def test_expired_authentication_error(self) -> None:
        fake = _FakeEE(init_exc=Exception("invalid_grant: Token has been expired or revoked"))
        res = ee_service.initialize_earth_engine(project_id="demo-proj", ee_module=fake)
        self.assertFalse(res["initialized"])
        self.assertEqual(res["error"]["category"], "expired_auth")

    def test_timeout_error_classification(self) -> None:
        with patch("services.earth_engine_service.time.sleep", return_value=None):
            fake = _FakeEE(init_exc=TimeoutError("Request timed out"))
            res = ee_service.initialize_earth_engine(project_id="demo-proj", ee_module=fake)
        self.assertFalse(res["initialized"])
        self.assertEqual(res["error"]["category"], "timeout")

    def test_permission_denied_error(self) -> None:
        fake = _FakeEE(init_exc=Exception("403 Caller does not have permission on project"))
        res = ee_service.initialize_earth_engine(project_id="demo-proj", ee_module=fake)
        self.assertFalse(res["initialized"])
        self.assertEqual(res["error"]["category"], "permission_denied")

    def test_empty_satellite_collection(self) -> None:
        fake = _FakeEE(s2_count=0, dw_count=0)
        report = ee_service.verify_dataset_access(cache_result=False, ee_module=fake)
        self.assertEqual(report["status"], "ok")
        self.assertEqual(report["datasets"]["sentinel2"]["periods"]["2019"]["image_count"], 0)
        self.assertEqual(report["datasets"]["dynamic_world"]["periods"]["2026"]["image_count"], 0)

    def test_required_band_verification_and_missing_bands(self) -> None:
        fake_ok = _FakeEE(s2_count=3, dw_count=4)
        report_ok = ee_service.verify_dataset_access(cache_result=False, ee_module=fake_ok)
        self.assertTrue(report_ok["datasets"]["sentinel2"]["periods"]["2019"]["all_required_bands_present"])
        self.assertTrue(report_ok["datasets"]["dynamic_world"]["periods"]["2026"]["all_required_bands_present"])

        ee_service.reset_state()
        fake_missing = _FakeEE(s2_count=3, dw_count=4, s2_bands=["B2", "B3"], dw_bands=["water"])
        report_miss = ee_service.verify_dataset_access(cache_result=False, ee_module=fake_missing)
        s2_info = report_miss["datasets"]["sentinel2"]["periods"]["2019"]
        self.assertFalse(s2_info["all_required_bands_present"])
        self.assertIn("SCL", s2_info["missing_bands"])

    def test_diagnostic_endpoints_and_simulated_independence(self) -> None:
        # Health stays fast and preserves Mission 01 fields
        h = self.client.get("/api/health")
        self.assertEqual(h.status_code, 200)
        body = h.json()
        self.assertEqual(body["status"], "ok")
        self.assertIn("earth_engine", body)
        self.assertIn("configured", body["earth_engine"])
        self.assertIn("connected", body["earth_engine"])

        st = self.client.get("/api/earth-engine/status")
        self.assertEqual(st.status_code, 200)
        for key in ("enabled", "configured", "initialized", "authenticated", "connected", "status"):
            self.assertIn(key, st.json())

        ds = self.client.get("/api/earth-engine/datasets")
        self.assertEqual(ds.status_code, 200)
        self.assertIn("datasets", ds.json())

        # Mocked POST /api/earth-engine/test
        fake_diag = {"timestamp": "2026-01-01T00:00:00+00:00", "status": "ready", "mode": "earthengine"}
        with patch("main.ee_service.get_connection_diagnostics", return_value=fake_diag):
            t_res = self.client.post("/api/earth-engine/test")
            self.assertEqual(t_res.status_code, 200)
            self.assertEqual(t_res.json()["status"], "ready")


if __name__ == "__main__":
    unittest.main(verbosity=2)

