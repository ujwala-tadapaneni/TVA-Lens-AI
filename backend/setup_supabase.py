"""Set up local, ignored environment files for this project's Supabase history."""
import subprocess
from getpass import getpass
from pathlib import Path

from dotenv import dotenv_values, set_key

ROOT = Path(__file__).resolve().parent.parent
SERVER = ROOT / "backend" / ".env"
BROWSER = ROOT / "frontend" / ".env.local"


def configure():
    for path in [SERVER, BROWSER]:
        name = path.relative_to(ROOT).as_posix()
        if path.is_symlink() or subprocess.run(
            ["git", "check-ignore", "-q", "--", name], cwd=ROOT
        ).returncode:
            raise SystemExit(f"Check that {name} is ignored and untracked before setup.")
    defaults = dotenv_values(SERVER.parent / "supabase.env.example", interpolate=False)
    public = dotenv_values(BROWSER.parent / "supabase.env.example", interpolate=False)
    old = dotenv_values(SERVER, interpolate=False)
    web = dotenv_values(BROWSER, interpolate=False)
    if (old.get("SUPABASE_URL") not in (None, "", defaults["SUPABASE_URL"])
            or web.get("NEXT_PUBLIC_SUPABASE_URL") not in (None, "", public["NEXT_PUBLIC_SUPABASE_URL"])):
        raise SystemExit("A different Supabase project is configured. Review both files manually.")
    if old.get("SUPABASE_SECRET_KEY", ""):
        defaults["SUPABASE_SECRET_KEY"] = old["SUPABASE_SECRET_KEY"]
    else:
        defaults["SUPABASE_SECRET_KEY"] = getpass("Paste the TerraLens backend secret key (hidden): ").strip()
    if defaults["SUPABASE_SECRET_KEY"] and not defaults["SUPABASE_SECRET_KEY"].startswith("sb_secret_"):
        raise SystemExit("Expected a Supabase secret key starting with sb_secret_.")
    # Keep the existing backend URL, including any custom local port.
    if web.get("NEXT_PUBLIC_API_URL"):
        public.pop("NEXT_PUBLIC_API_URL")
    for target, values in ((SERVER, defaults), (BROWSER, public)):
        target.touch(mode=0o600, exist_ok=True)
        for key, value in values.items():
            set_key(str(target), key, value, quote_mode="always")
    if defaults["SUPABASE_SECRET_KEY"]:
        print("Supabase settings saved. Verify NEXT_PUBLIC_API_URL and run python check_connection.py.")
    else:
        print("Supabase settings saved; backend secret key is still missing. Cloud requests will fail closed until configured.")


if __name__ == "__main__":
    configure()
