"""User account registration, login, and token verification service.

Uses Supabase (`public.users` table) when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
are configured in backend/.env. Falls back transparently to a local SQLite database
(backend/data/users.db) with the same schema for offline/local development.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import config

logger = logging.getLogger("terralens.auth")

USERS_DB_PATH: Path = config.DATA_DIR / "users.db"
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
_EPHEMERAL_SECRET = os.urandom(32).hex()


def _get_auth_secret() -> str:
    return (getattr(config, "AUTH_SECRET", "") or os.getenv("AUTH_SECRET", "") or _EPHEMERAL_SECRET)


def _use_supabase() -> bool:
    return bool(config.SUPABASE_URL and config.SUPABASE_SERVICE_ROLE_KEY)


def _supabase_client():
    from supabase import create_client  # type: ignore

    return create_client(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY)


def _ensure_sqlite() -> sqlite3.Connection:
    USERS_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(USERS_DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            full_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return f"pbkdf2_sha256${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_b64, dk_b64 = stored_hash.split("$", 2)
        if scheme != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64.encode())
        expected = base64.b64decode(dk_b64.encode())
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def create_access_token(user: dict[str, Any]) -> str:
    header = base64.urlsafe_b64encode(json.dumps({"alg": "HS256", "typ": "TLT"}).encode()).rstrip(b"=")
    payload = base64.urlsafe_b64encode(
        json.dumps(
            {
                "sub": user["id"],
                "email": user["email"],
                "full_name": user["full_name"],
                "role": user.get("role", "user"),
                "exp": int(time.time()) + TOKEN_TTL_SECONDS,
            }
        ).encode()
    ).rstrip(b"=")
    signing_input = header + b"." + payload
    sig = hmac.new(_get_auth_secret().encode("utf-8"), signing_input, hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=")
    return f"{header.decode()}.{payload.decode()}.{sig_b64.decode()}"


def verify_access_token(token: str) -> dict[str, Any]:
    parts = token.strip().split(".")
    if len(parts) != 3:
        raise ValueError("Invalid token format")
    header_b64, payload_b64, sig_b64 = parts
    signing_input = f"{header_b64}.{payload_b64}".encode("utf-8")
    expected_sig = base64.urlsafe_b64encode(
        hmac.new(_get_auth_secret().encode("utf-8"), signing_input, hashlib.sha256).digest()
    ).rstrip(b"=").decode()
    if not hmac.compare_digest(sig_b64, expected_sig):
        raise ValueError("Invalid token signature")
    pad = "=" * (-len(payload_b64) % 4)
    data = json.loads(base64.urlsafe_b64decode((payload_b64 + pad).encode()).decode("utf-8"))
    if int(data.get("exp", 0)) < int(time.time()):
        raise ValueError("Token has expired")
    return data


def _sanitize_user(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "email": row["email"],
        "full_name": row["full_name"],
        "role": row.get("role", "user"),
        "created_at": row.get("created_at"),
    }


def _get_user_by_email(email: str) -> Optional[dict[str, Any]]:
    normalized = email.strip().lower()
    if _use_supabase():
        client = _supabase_client()
        resp = client.table("users").select("*").eq("email", normalized).limit(1).execute()
        rows = getattr(resp, "data", None) or []
        return rows[0] if rows else None

    conn = _ensure_sqlite()
    try:
        cur = conn.execute("SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1", (normalized,))
        row = cur.fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def register_user(email: str, password: str, full_name: str) -> dict[str, Any]:
    normalized = email.strip().lower()
    name = full_name.strip()
    if _get_user_by_email(normalized) is not None:
        raise ValueError("An account with this email already exists")

    now = datetime.now(timezone.utc).isoformat()
    user_id = str(uuid.uuid4())
    pw_hash = hash_password(password)
    record = {
        "id": user_id,
        "email": normalized,
        "full_name": name,
        "password_hash": pw_hash,
        "role": "user",
        "created_at": now,
        "updated_at": now,
    }

    if _use_supabase():
        client = _supabase_client()
        resp = client.table("users").insert(record).execute()
        inserted = (getattr(resp, "data", None) or [record])[0]
        backend = "supabase"
    else:
        conn = _ensure_sqlite()
        try:
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, password_hash, role, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, normalized, name, pw_hash, "user", now, now),
            )
            conn.commit()
        finally:
            conn.close()
        inserted = record
        backend = "local_sqlite"

    public_user = _sanitize_user(inserted)
    return {
        "access_token": create_access_token(public_user),
        "token_type": "bearer",
        "auth_backend": backend,
        "user": public_user,
    }


def login_user(email: str, password: str) -> dict[str, Any]:
    row = _get_user_by_email(email)
    if row is None or not verify_password(password, row.get("password_hash", "")):
        raise PermissionError("Invalid email or password")

    public_user = _sanitize_user(row)
    return {
        "access_token": create_access_token(public_user),
        "token_type": "bearer",
        "auth_backend": "supabase" if _use_supabase() else "local_sqlite",
        "user": public_user,
    }


def get_current_user_from_token(token: str) -> dict[str, Any]:
    payload = verify_access_token(token)
    row = _get_user_by_email(payload.get("email", ""))
    if row is None:
        raise PermissionError("User account not found")
    return _sanitize_user(row)
