"""Private TerraLens history via Supabase Auth, Data API and Storage. No SDK needed."""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import tempfile
import threading
import time
import uuid
import zipfile
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any

import httpx
from fastapi import HTTPException

from config import SUPABASE_ARCHIVE_MAX_BYTES

logger = logging.getLogger("terralens.supabase")
TABLE = "/rest/v1/terralens_searches"
BUCKET = "terralens-private"
CORE = {"request.json", "metadata.json", "grid.json", "layers.json", "labels.csv",
        "results.json", "hotspots.json", "pixels.npz", "before.png", "after.png"}
EXTRA = {"blind_review_sheet.pdf", "metrics.csv", "timeline.json", "reference.csv", "original_report.pdf", "validation.json"}
LOCK = threading.Lock()
MAX_BYTES = SUPABASE_ARCHIVE_MAX_BYTES


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat()


def digest(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def allowed(name: str) -> bool:
    return name in CORE | EXTRA or bool(re.fullmatch(r"[a-z0-9_]+[.]png", name))


def pack(directory: Path) -> bytes:
    files = [p for p in directory.iterdir() if allowed(p.name)]
    names = {p.name for p in files}
    layers = json.loads((directory/"layers.json").read_text(encoding="utf-8"))["layers"]
    if not CORE.union(v["filename"] for v in layers.values()).issubset(names):
        raise ValueError("Incomplete analysis outputs")
    if any(p.is_symlink() or not p.is_file() for p in files):
        raise ValueError("Invalid archive input")
    if sum(p.stat().st_size for p in files) > MAX_BYTES:
        raise ValueError("Analysis outputs exceed the configured Supabase archive limit.")
    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(files):
            z.writestr(p.name, p.read_bytes())
    archive = buf.getvalue()
    if len(archive) > MAX_BYTES:
        raise ValueError("Compressed analysis archive exceeds the configured size limit.")
    return archive


class History:
    def __init__(
        self,
        url: str,
        public: str,
        secret: str,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        url = url.rstrip("/")
        if not re.fullmatch(r"https://[a-z0-9-]+[.]supabase[.]co", url):
            raise RuntimeError("Set SUPABASE_URL to the HTTPS Supabase project URL")
        if not public.startswith("sb_publishable_"):
            raise RuntimeError("Set the Supabase publishable key.")
        if secret and not secret.startswith("sb_secret_"):
            raise RuntimeError("Set a server-only Supabase secret key.")
        self.public = public
        self.secret = secret
        self.client = httpx.Client(base_url=url, transport=transport, timeout=45, follow_redirects=False)
        self._health_checked_at = 0.0
        self._health_status = {"database_connected": False, "storage_connected": False}
        self._health_lock = threading.Lock()

    @property
    def is_configured(self) -> bool:
        return bool(self.secret)

    @classmethod
    def configured(cls) -> History | None:
        mode = os.getenv("STORAGE_MODE", "local").strip().lower()
        if mode == "local" and os.getenv("APP_ENV", "").lower() not in ("production","prod"):
            return None
        if mode != "supabase":
            raise RuntimeError("Use STORAGE_MODE=supabase in production")
        return cls(*(os.getenv(k,"") for k in
                     ["SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","SUPABASE_SECRET_KEY"]))

    def call(
        self,
        method: str,
        path: str,
        *,
        token: str | None = None,
        headers: dict[str, str] | None = None,
        timeout: float | None = None,
        retry: bool = True,
        **kwargs: Any,
    ) -> httpx.Response:
        # Never combine a user JWT with the privileged key.
        if token is None and not self.secret:
            raise HTTPException(503, "Supabase server credential is not configured.")
        h = {"apikey": self.secret} if token is None else {
            "apikey": self.public, "Authorization": "Bearer "+token}
        h.update(headers or {})
        attempts = 1 if not retry or (method=="POST" and path==TABLE) else 3
        for attempt in range(attempts):
            try:
                if timeout is not None:
                    kwargs["timeout"] = timeout
                r=self.client.request(method,path,headers=h,**kwargs)
                if r.is_success:
                    return r
                if token and r.status_code in (400,401,403):
                    raise HTTPException(401,"Session expired. Sign in again.")
                if r.status_code not in (429,500,502,503,504):
                    break
            except httpx.TransportError:
                pass
            if attempt+1 < attempts:
                time.sleep(.25 * (2**attempt))
        raise HTTPException(503,"Supabase request failed. Check project, permissions, bucket and quota.")

    def user(self, token: str) -> str:
        if not token or not re.fullmatch(r"[\w.-]{10,8192}",token,flags=re.ASCII):
            raise HTTPException(401,"Sign in first")
        user = self.call("GET","/auth/v1/user",token=token).json()
        try:
            return str(uuid.UUID(user["id"]))
        except (ValueError, KeyError, TypeError):
            raise HTTPException(401,"Invalid user session")

    def check_bucket(self) -> None:
        info = self.call("GET","/storage/v1/bucket/"+BUCKET).json()
        if info.get("public") is not False:
            raise HTTPException(503,"History requires a private bucket")

    def check_connection(self) -> dict[str, bool]:
        with self._health_lock:
            now = time.monotonic()
            if now - self._health_checked_at < 30:
                return dict(self._health_status)
            status = {"database_connected": False, "storage_connected": False}
            if self.is_configured:
                try:
                    self.call(
                        "GET", TABLE, params={"select": "analysis_id", "limit": 0},
                        timeout=3.0, retry=False,
                    )
                    status["database_connected"] = True
                except (HTTPException, ValueError):
                    logger.warning("Supabase database connectivity check failed.")
                try:
                    bucket = self.call(
                        "GET", "/storage/v1/bucket/" + BUCKET,
                        timeout=3.0, retry=False,
                    ).json()
                    if bucket.get("public") is not False:
                        raise HTTPException(503, "History requires a private bucket")
                    status["storage_connected"] = True
                except (HTTPException, ValueError):
                    logger.warning("Supabase private storage connectivity check failed.")
            self._health_status = status
            self._health_checked_at = now
            return dict(status)

    def create(
        self,
        owner: str,
        key: str,
        request: dict[str, Any],
        mode: str,
        created_at: str | None = None,
    ) -> None:
        saved_request = dict(request)
        saved_request["selection_type"] = "polygon" if saved_request.get("geometry") else "radius"
        row = dict(owner_id=owner,analysis_id=key,request_data=saved_request,
                   location=request["location"],mode=mode,status="processing")
        if created_at:
            row["created_at"]=created_at
        self.call("POST", TABLE, json=row, headers={"Prefer":"return=minimal"})

    def find(self, owner: str, key: str) -> dict[str, Any]:
        if not re.fullmatch("[0-9a-f]{32}",key):
            raise HTTPException(404,"Analysis not found")
        rows=self.call("GET", TABLE, params={"owner_id":"eq."+owner,
                       "analysis_id":"eq."+key,"limit":1}).json()
        if not rows:
            raise HTTPException(404,"Analysis not found")
        return rows[0]

    def history(
        self,
        owner: str,
        limit: int,
        offset: int,
        search: str | None = None,
        status: str | None = None,
        year: int | None = None,
        mode: str | None = None,
        selection_type: str | None = None,
    ) -> list[dict[str, Any]]:
        params = {
            "select":"analysis_id,created_at,finished_at,location,mode,status,request_data,error_message,report_path,results",
            "owner_id":"eq."+owner,"order":"created_at.desc,analysis_id.desc",
            "limit":limit,"offset":offset}
        if search:
            params["location"] = "ilike.*" + search + "*"
        if status:
            params["status"] = "eq." + status
        if year is not None:
            params["request_data->>start_year"] = "eq." + str(year)
        if mode:
            params["mode"] = "eq." + mode
        if selection_type:
            params["request_data->>selection_type"] = "eq." + selection_type
        return self.call("GET", TABLE, params=params).json()

    def update(self, owner: str, key: str, data: dict[str, Any]) -> None:
        rows=self.call("PATCH", TABLE, params={"analysis_id":"eq."+key,
            "owner_id":"eq."+owner,"select":"analysis_id"},json=data,
            headers={"Prefer":"return=representation"}).json()
        if not rows:
            raise HTTPException(503,"Could not save history")

    def failed(self, owner: str, key: str, message: str = "Analysis interrupted. Retry this search.") -> None:
        # A stale poll on another worker must never reverse a completed upload.
        self.call("PATCH", TABLE, params={
            "analysis_id": "eq." + key, "owner_id": "eq." + owner, "status": "eq.processing",
        }, json={"status": "failed", "finished_at": timestamp(), "error_message": message},
            headers={"Prefer": "return=minimal"})

    def finish(
        self,
        owner: str,
        folder: Path,
        pdf: bytes,
        validation: dict[str, Any],
    ) -> None:
        if not pdf.startswith(b"%PDF"):
            raise ValueError("Report generation failed")
        if len(pdf) > MAX_BYTES:
            raise ValueError("Generated PDF exceeds the configured Supabase size limit.")
        self.check_bucket()
        key=folder.name
        data = pack(folder)
        prefix=f"{owner}/{key}/{uuid.uuid4().hex}/"
        objects={"report":(pdf,"pdf","application/pdf"),"archive":(data,"zip","application/zip")}
        row={"validation":validation,"archive_bytes":len(data)}
        for label in ["results","hotspots","layers"]:
            row[label]=json.loads((folder/(label+".json")).read_text(encoding="utf-8"))
        for name,(body,ext,mime) in objects.items():
            path=prefix+name+"."+ext
            self.call("POST","/storage/v1/object/"+BUCKET+"/"+path,content=body,
                      headers={"Content-Type":mime,"x-upsert":"true"})
            row[name+"_path"]=path
            row[name+"_sha256"]=digest(body)
        # Never advertise a successful job before both objects are stored.
        row.update(status="completed",finished_at=timestamp(),error_message=None)
        self.update(owner,key,row)

    def download(self, owner: str, row: dict[str, Any], name: str) -> bytes:
        ext={"archive":"zip","report":"pdf"}[name]
        expected=row.get(name+"_path") or ""
        base=re.escape(f"{owner}/{row['analysis_id']}/")
        if not re.fullmatch(base+r"[a-f0-9]{32}/"+name+r"[.]"+ext, expected):
            raise HTTPException(409,"Invalid file reference")
        if row["status"]!="completed":
            raise HTTPException(409,"Archived file unavailable")
        data=self.call("GET","/storage/v1/object/authenticated/"+BUCKET+"/"+expected).content
        if digest(data)!=row[name+"_sha256"]:
            raise HTTPException(502,"Archive verification failed")
        return data

    def restore(self, owner: str, row: dict[str, Any], folder: Path) -> None:
        # Extract only allowed regular files to a new directory, never to arbitrary ZIP paths.
        with LOCK:
            if (folder/"status.json").exists():
                return
            raw=self.download(owner,row,"archive")
            folder.parent.mkdir(parents=True,exist_ok=True)
            with tempfile.TemporaryDirectory(dir=folder.parent) as scratch:
                stage=Path(scratch)/"job"
                stage.mkdir()
                with zipfile.ZipFile(BytesIO(raw)) as z:
                    names=z.namelist()
                    if (len(set(names))!=len(names) or not CORE.issubset(names)
                            or not all(allowed(s) for s in names)
                            or sum(f.file_size for f in z.infolist())>MAX_BYTES):
                        raise HTTPException(502,"Invalid saved analysis")
                    for member in names:
                        (stage/member).write_bytes(z.read(member))
                (stage/"status.json").write_text(json.dumps({
                    "analysis_id":row["analysis_id"],"mode":row["mode"],
                    "status":"completed","stage":"Restored","progress":100}))
                stage.rename(folder)
