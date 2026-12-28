"""Multi-user profile, preferences, saved locations, and personal summary service.

Uses Supabase PostgreSQL (profiles, user_preferences, saved_locations, terralens_searches)
when CLOUD (History) is configured, and falls back to local SQLite (backend/data/account.db)
with the identical schema for local/offline development.
"""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import HTTPException

import config

ACCOUNT_DB_PATH: Path = config.DATA_DIR / "account.db"
LOCAL_OWNER_ID = "local-dev-user"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _owner_or_local(owner: Optional[str]) -> str:
    return owner or LOCAL_OWNER_ID


def _conn() -> sqlite3.Connection:
    ACCOUNT_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(str(ACCOUNT_DB_PATH))
    c.row_factory = sqlite3.Row
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS profiles (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL DEFAULT '',
            avatar_url TEXT,
            organization TEXT NOT NULL DEFAULT '',
            occupation TEXT NOT NULL DEFAULT '',
            country TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS user_preferences (
            user_id TEXT PRIMARY KEY,
            default_location TEXT NOT NULL DEFAULT 'Visakhapatnam',
            default_radius REAL NOT NULL DEFAULT 1.0,
            preferred_map_layer TEXT NOT NULL DEFAULT 'changeMask',
            preferred_measurement_unit TEXT NOT NULL DEFAULT 'km2',
            default_start_year INTEGER NOT NULL DEFAULT 2019,
            default_end_year INTEGER NOT NULL DEFAULT 2026,
            overlay_opacity INTEGER NOT NULL DEFAULT 45,
            notification_preferences TEXT NOT NULL DEFAULT '{"analysis_complete": true, "validation_reminder": false}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS saved_locations (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            location_name TEXT NOT NULL,
            custom_name TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            selection_type TEXT NOT NULL,
            radius_km REAL,
            polygon_geometry TEXT,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )
    c.commit()
    return c


def get_profile(cloud: Any, owner: Optional[str]) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    if cloud:
        rows = cloud.call(
            "GET", "/rest/v1/profiles", params={"id": f"eq.{uid}", "limit": 1}
        ).json()
        if rows:
            return rows[0]
        created = {"id": uid, "full_name": "", "organization": "", "occupation": "", "country": ""}
        res = cloud.call(
            "POST", "/rest/v1/profiles", json=created, headers={"Prefer": "return=representation"}
        ).json()
        return res[0] if res else {**created, "created_at": _now(), "updated_at": _now()}

    db = _conn()
    try:
        row = db.execute("SELECT * FROM profiles WHERE id = ?", (uid,)).fetchone()
        if row:
            return dict(row)
        now = _now()
        db.execute(
            "INSERT INTO profiles (id, full_name, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (uid, "", now, now),
        )
        db.commit()
        return dict(db.execute("SELECT * FROM profiles WHERE id = ?", (uid,)).fetchone())
    finally:
        db.close()


def update_profile(cloud: Any, owner: Optional[str], payload: dict[str, Any]) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    allowed = {k: str(v).strip()[:160] for k, v in payload.items() if k in {"full_name", "organization", "occupation", "country", "avatar_url"} and v is not None}
    if cloud:
        get_profile(cloud, uid)
        rows = cloud.call(
            "PATCH",
            "/rest/v1/profiles",
            params={"id": f"eq.{uid}"},
            json={**allowed, "updated_at": _now()},
            headers={"Prefer": "return=representation"},
        ).json()
        return rows[0] if rows else get_profile(cloud, uid)

    db = _conn()
    try:
        get_profile(None, uid)
        if allowed:
            sets = ", ".join(f"{k} = ?" for k in allowed)
            db.execute(
                f"UPDATE profiles SET {sets}, updated_at = ? WHERE id = ?",
                (*allowed.values(), _now(), uid),
            )
            db.commit()
        return dict(db.execute("SELECT * FROM profiles WHERE id = ?", (uid,)).fetchone())
    finally:
        db.close()


def get_preferences(cloud: Any, owner: Optional[str]) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    if cloud:
        rows = cloud.call(
            "GET", "/rest/v1/user_preferences", params={"user_id": f"eq.{uid}", "limit": 1}
        ).json()
        if rows:
            return rows[0]
        created = {"user_id": uid}
        res = cloud.call(
            "POST", "/rest/v1/user_preferences", json=created, headers={"Prefer": "return=representation"}
        ).json()
        return res[0] if res else created

    db = _conn()
    try:
        row = db.execute("SELECT * FROM user_preferences WHERE user_id = ?", (uid,)).fetchone()
        if not row:
            now = _now()
            db.execute(
                "INSERT INTO user_preferences (user_id, created_at, updated_at) VALUES (?, ?, ?)",
                (uid, now, now),
            )
            db.commit()
            row = db.execute("SELECT * FROM user_preferences WHERE user_id = ?", (uid,)).fetchone()
        d = dict(row)
        try:
            d["notification_preferences"] = json.loads(d.get("notification_preferences") or "{}")
        except Exception:
            d["notification_preferences"] = {}
        return d
    finally:
        db.close()


def update_preferences(cloud: Any, owner: Optional[str], payload: dict[str, Any]) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    fields = {
        "default_location",
        "default_radius",
        "preferred_map_layer",
        "preferred_measurement_unit",
        "default_start_year",
        "default_end_year",
        "overlay_opacity",
        "notification_preferences",
    }
    clean = {k: v for k, v in payload.items() if k in fields and v is not None}
    if "preferred_measurement_unit" in clean and clean["preferred_measurement_unit"] not in {"km2", "ha", "m2"}:
        raise HTTPException(422, "preferred_measurement_unit must be km2, ha, or m2")
    if "overlay_opacity" in clean:
        op = int(clean["overlay_opacity"])
        if not (0 <= op <= 100):
            raise HTTPException(422, "overlay_opacity must be between 0 and 100")
        clean["overlay_opacity"] = op

    if cloud:
        get_preferences(cloud, uid)
        rows = cloud.call(
            "PATCH",
            "/rest/v1/user_preferences",
            params={"user_id": f"eq.{uid}"},
            json={**clean, "updated_at": _now()},
            headers={"Prefer": "return=representation"},
        ).json()
        return rows[0] if rows else get_preferences(cloud, uid)

    db = _conn()
    try:
        get_preferences(None, uid)
        if clean:
            values = []
            cols = []
            for k, v in clean.items():
                cols.append(f"{k} = ?")
                values.append(json.dumps(v) if k == "notification_preferences" else v)
            db.execute(
                f"UPDATE user_preferences SET {', '.join(cols)}, updated_at = ? WHERE user_id = ?",
                (*values, _now(), uid),
            )
            db.commit()
        return get_preferences(None, uid)
    finally:
        db.close()


def list_saved_locations(cloud: Any, owner: Optional[str]) -> list[dict[str, Any]]:
    uid = _owner_or_local(owner)
    if cloud:
        return cloud.call(
            "GET",
            "/rest/v1/saved_locations",
            params={"user_id": f"eq.{uid}", "order": "created_at.desc"},
        ).json()

    db = _conn()
    try:
        rows = db.execute(
            "SELECT * FROM saved_locations WHERE user_id = ? ORDER BY created_at DESC", (uid,)
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            if d.get("polygon_geometry"):
                try:
                    d["polygon_geometry"] = json.loads(d["polygon_geometry"])
                except Exception:
                    d["polygon_geometry"] = None
            out.append(d)
        return out
    finally:
        db.close()


def create_saved_location(cloud: Any, owner: Optional[str], payload: dict[str, Any]) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    sel_type = str(payload.get("selection_type", "radius")).lower()
    if sel_type not in {"radius", "polygon"}:
        raise HTTPException(422, "selection_type must be 'radius' or 'polygon'")
    loc_name = str(payload.get("location_name", "")).strip()[:120]
    custom_name = str(payload.get("custom_name") or loc_name).strip()[:120]
    if not custom_name:
        raise HTTPException(422, "custom_name is required")
    lat = float(payload["latitude"])
    lon = float(payload["longitude"])
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(422, "Coordinates out of bounds")

    now = _now()
    rec = {
        "id": str(uuid.uuid4()),
        "user_id": uid,
        "location_name": loc_name or custom_name,
        "custom_name": custom_name,
        "latitude": lat,
        "longitude": lon,
        "selection_type": sel_type,
        "radius_km": payload.get("radius_km") if sel_type == "radius" else None,
        "polygon_geometry": payload.get("polygon_geometry") if sel_type == "polygon" else None,
        "notes": str(payload.get("notes", "")).strip()[:500],
        "created_at": now,
        "updated_at": now,
    }
    if cloud:
        rows = cloud.call(
            "POST", "/rest/v1/saved_locations", json=rec, headers={"Prefer": "return=representation"}
        ).json()
        return rows[0] if rows else rec

    db = _conn()
    try:
        db.execute(
            """
            INSERT INTO saved_locations
            (id, user_id, location_name, custom_name, latitude, longitude, selection_type, radius_km, polygon_geometry, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec["id"], uid, rec["location_name"], rec["custom_name"], lat, lon, sel_type,
                rec["radius_km"], json.dumps(rec["polygon_geometry"]) if rec["polygon_geometry"] else None,
                rec["notes"], now, now,
            ),
        )
        db.commit()
        return rec
    finally:
        db.close()


def update_saved_location(cloud: Any, owner: Optional[str], loc_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    updates = {}
    if "custom_name" in payload and payload["custom_name"] is not None:
        name = str(payload["custom_name"]).strip()[:120]
        if not name:
            raise HTTPException(422, "custom_name cannot be empty")
        updates["custom_name"] = name
    if "notes" in payload and payload["notes"] is not None:
        updates["notes"] = str(payload["notes"]).strip()[:500]
    if not updates:
        raise HTTPException(422, "No valid fields to update")

    if cloud:
        rows = cloud.call(
            "PATCH",
            "/rest/v1/saved_locations",
            params={"id": f"eq.{loc_id}", "user_id": f"eq.{uid}"},
            json={**updates, "updated_at": _now()},
            headers={"Prefer": "return=representation"},
        ).json()
        if not rows:
            raise HTTPException(404, "Saved location not found")
        return rows[0]

    db = _conn()
    try:
        sets = ", ".join(f"{k} = ?" for k in updates)
        cur = db.execute(
            f"UPDATE saved_locations SET {sets}, updated_at = ? WHERE id = ? AND user_id = ?",
            (*updates.values(), _now(), loc_id, uid),
        )
        db.commit()
        if cur.rowcount == 0:
            raise HTTPException(404, "Saved location not found")
        row = db.execute("SELECT * FROM saved_locations WHERE id = ? AND user_id = ?", (loc_id, uid)).fetchone()
        d = dict(row)
        if d.get("polygon_geometry"):
            d["polygon_geometry"] = json.loads(d["polygon_geometry"])
        return d
    finally:
        db.close()


def delete_saved_location(cloud: Any, owner: Optional[str], loc_id: str) -> dict[str, Any]:
    uid = _owner_or_local(owner)
    if cloud:
        rows = cloud.call(
            "DELETE",
            "/rest/v1/saved_locations",
            params={"id": f"eq.{loc_id}", "user_id": f"eq.{uid}"},
            headers={"Prefer": "return=representation"},
        ).json()
        if not rows:
            raise HTTPException(404, "Saved location not found")
        return {"deleted": True, "id": loc_id}

    db = _conn()
    try:
        cur = db.execute("DELETE FROM saved_locations WHERE id = ? AND user_id = ?", (loc_id, uid))
        db.commit()
        if cur.rowcount == 0:
            raise HTTPException(404, "Saved location not found")
        return {"deleted": True, "id": loc_id}
    finally:
        db.close()


def build_account_summary(cloud: Any, owner: Optional[str], local_analyses: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute real personalized account statistics with zero fabricated numbers."""
    saved_locs = list_saved_locations(cloud, owner)
    if cloud:
        rows = cloud.history(_owner_or_local(owner), limit=100, offset=0)
        total_analyses = len(rows)
        total_reports = sum(1 for r in rows if r.get("report_path"))
        completed_validations = sum(
            1 for r in rows
            if isinstance(r.get("results"), dict) and r["results"].get("validation_status") == "completed"
        )
        cumulative_area_km2 = round(
            sum(
                float((r.get("results") or {}).get("total_area_km2") or 0.0)
                for r in rows
                if isinstance(r.get("results"), dict)
            ),
            4,
        )
        recent = rows[:5]
    else:
        total_analyses = len(local_analyses)
        total_reports = sum(
            1 for item in local_analyses
            if (config.DATA_DIR / item["analysis_id"] / "report.pdf").exists()
        )
        completed_validations = sum(
            1 for item in local_analyses
            if (config.DATA_DIR / item["analysis_id"] / "validation.json").exists()
        )
        cumulative_area_km2 = round(
            sum(float(item.get("total_area_km2") or 0.0) for item in local_analyses),
            4,
        )
        recent = local_analyses[:5]

    return {
        "total_analyses": total_analyses,
        "total_reports": total_reports,
        "saved_locations_count": len(saved_locs),
        "completed_validations": completed_validations,
        "cumulative_area_analyzed_km2": cumulative_area_km2,
        "area_note": "Cumulative sum across analyses; overlapping regions may be counted more than once.",
        "most_recent_analysis": recent[0] if recent else None,
        "recent_analyses": recent,
        "saved_locations": saved_locs[:5],
    }
