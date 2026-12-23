"""Import a completed trusted local TVA Lens job as a NEW snapshot. One job per explicit invocation."""
import argparse
from datetime import datetime, timezone
from getpass import getpass
import os
import re
import uuid
from pathlib import Path
from shutil import rmtree
from shutil import copyfile

import httpx
import json
from main import CLOUD, build_analysis_pdf, DATA_DIR, get_validation
from supabase_history import CORE, allowed


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path, obj):
    path.write_text(json.dumps(obj),encoding="utf-8")




def backfill(db, owner, p):
    if not re.fullmatch("(?:[0-9a-f]{12}|[0-9a-f]{32})", p.name) or p.is_symlink():
        raise ValueError("Choose a trusted local folder named with a 12 or 32 digit hex analysis ID.")
    if any(x.is_symlink() for x in p.iterdir()):
        raise ValueError("Symlinks are unsupported")
    status=read(p/"status.json")
    if status["status"]!="completed":
        raise ValueError("Choose a completed job.")
    request=read(p/"request.json")
    stamp=datetime.fromtimestamp((p/"request.json").stat().st_mtime,timezone.utc).isoformat()
    missing=CORE.difference(f.name for f in p.iterdir())
    if missing:
        raise ValueError("Incomplete local analysis. Missing "+", ".join(sorted(missing)))
    key=uuid.uuid4().hex
    folder=DATA_DIR/key
    folder.mkdir()
    try:
        # An updated review may be imported as a new version without replacing the original PDF.
        for f in p.iterdir():
            if allowed(f.name):
                copyfile(f,folder/f.name)
        if (p/"report.pdf").exists():
            copyfile(p/"report.pdf",folder/"original_report.pdf")
        for name in ["layers","results","metadata","hotspots","validation","timeline","status"]:
            if name=="status":
                save(folder/"status.json",status)
            if not (folder/(name+".json")).exists():
                continue
            obj=read(folder/(name+".json"))
            obj["analysis_id"]=key
            obj["imported_from"]=p.name
            if name=="layers":
                for layer in obj["layers"]:
                    obj["layers"][layer]["url"]=f"/outputs/{key}/{obj['layers'][layer]['filename']}"
            save(folder/(name+".json"),obj)
        v=get_validation(key)
        d=read(folder/"results.json")
        pdf=build_analysis_pdf(key).read_bytes()
        db.create(owner,key,request,d["mode"],d.get("generated_at") or stamp)
        try:
            db.finish(owner,folder,pdf,v)
        except Exception:
            db.failed(owner,key)
            raise
        return key
    finally:
        rmtree(folder,ignore_errors=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    args=parser.parse_args()
    if CLOUD is None:
        raise SystemExit("Configure STORAGE_MODE=supabase in .env")
    email=input("Destination account email: ").strip()
    response=httpx.post(os.environ["SUPABASE_URL"].rstrip("/")+"/auth/v1/token?grant_type=password",
        headers={"apikey":CLOUD.public},json={"email":email,"password":getpass("Password: ")},timeout=30)
    if not response.is_success:
        raise SystemExit("Sign-in failed. Check account and email confirmation.")
    token=response.json()["access_token"]
    print("Saved new snapshot",backfill(CLOUD,CLOUD.user(token),args.folder))
