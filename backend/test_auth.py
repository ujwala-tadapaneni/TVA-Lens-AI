"""Offline unit tests for user registration, login, and bearer token verification."""

from __future__ import annotations

import shutil
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

import main
from services import auth_service


class AuthServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self._orig_db = auth_service.USERS_DB_PATH
        self._tmp_dir = auth_service.USERS_DB_PATH.parent / "_test_auth"
        self._tmp_dir.mkdir(parents=True, exist_ok=True)
        auth_service.USERS_DB_PATH = self._tmp_dir / "users_test.db"
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        auth_service.USERS_DB_PATH = self._orig_db
        if self._tmp_dir.exists():
            shutil.rmtree(self._tmp_dir, ignore_errors=True)

    def test_register_login_and_me(self) -> None:
        reg = self.client.post(
            "/api/auth/register",
            json={
                "email": "Researcher@TerraLens.AI",
                "password": "securepassword123",
                "full_name": "Terra Researcher",
            },
        )
        self.assertEqual(reg.status_code, 201)
        body = reg.json()
        self.assertIn("access_token", body)
        self.assertEqual(body["user"]["email"], "researcher@terralens.ai")
        self.assertNotIn("password_hash", body["user"])

        # Duplicate email rejected
        dup = self.client.post(
            "/api/auth/register",
            json={
                "email": "researcher@terralens.ai",
                "password": "anotherpassword",
                "full_name": "Duplicate User",
            },
        )
        self.assertEqual(dup.status_code, 409)

        # Wrong password rejected
        bad = self.client.post(
            "/api/auth/login",
            json={"email": "researcher@terralens.ai", "password": "wrong"},
        )
        self.assertEqual(bad.status_code, 401)

        # Valid login works
        ok = self.client.post(
            "/api/auth/login",
            json={"email": "researcher@terralens.ai", "password": "securepassword123"},
        )
        self.assertEqual(ok.status_code, 200)
        token = ok.json()["access_token"]

        # /api/auth/me returns profile
        me = self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["user"]["full_name"], "Terra Researcher")

        # Missing token rejected
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
