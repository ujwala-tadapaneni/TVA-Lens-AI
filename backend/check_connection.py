"""Read-only server check. Does not create users, jobs or objects."""
from dotenv import load_dotenv
from supabase_history import History, TABLE
load_dotenv()
db = History.configured()
if db is None:
    raise SystemExit("Set STORAGE_MODE=supabase and fill the backend Supabase variables first.")
if not db.is_configured:
    raise SystemExit("SUPABASE_SECRET_KEY is missing. Run setup_supabase.py and provide a server-only sb_secret_ key.")
db.check_bucket()
db.call("GET", TABLE, params={"select":"analysis_id","limit":0})
print("Supabase server check passed. The private bucket and Data API table are accessible.")
print("Run a signed-in analysis next to verify uploads and downloads.")
