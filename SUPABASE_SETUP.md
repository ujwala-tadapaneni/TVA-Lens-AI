# TVA Lens AI - Supabase setup

Supabase history is integrated into the existing application. The Supabase
project, `public.terralens_searches` table, RLS policies, and private
`terralens-private` bucket are already provisioned. No SQL migration, ZIP, or
patch application is required.

## 1. Create the first authentication user

In the Supabase dashboard, open **Authentication → Users → Add user**. Create
an email/password account and confirm the address if confirmation is enabled.
Each account sees only its own analyses. For a team-only deployment, disable
public signups after provisioning accounts.

## 2. Configure local environment files

Get a server key starting with `sb_secret_` from **Project Settings → API
Keys**. Keep it out of GitHub, chats, Copilot, and the browser. Only the
publishable key belongs in frontend variables. Rotate any previously exposed
Gemini credential separately.

From the project root, run:

~~~powershell
cd backend
if (!(Test-Path venv)) { py -3.12 -m venv venv }
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe setup_supabase.py
.\venv\Scripts\python.exe check_connection.py
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
~~~

`setup_supabase.py` securely prompts for the server key using a hidden input.
Press Enter to leave it unset temporarily; the backend starts in cloud mode but
rejects cloud history and analysis requests until the key is configured. The
script merges settings from the two `supabase.env.example` files into ignored
`backend/.env` and `frontend/.env.local`, preserving unrelated Earth Engine,
Gemini, and API URL values. Restart both applications after changing
environment variables. The local frontend API URL should point to
`http://127.0.0.1:8000` or `http://localhost:8000`.

Keep your working Earth Engine and Gemini settings. Storage mode and satellite
data mode are independent. Database setup does not enable or disable real
imagery. Check `/api/health` for `storage_mode` and `mode` separately.

## 3. Start the frontend

~~~powershell
cd frontend
npm.cmd ci
npm.cmd run dev
~~~

## 4. Verify an analysis is saved

Open `http://localhost:3000/analysis`, sign in, and run a small radius
analysis, then a polygon analysis. Open **History** in the workspace header and
confirm separate rows are shown. In the Supabase table editor, verify each row
has a unique 32-character ID and the exact request geometry. In Storage, verify
private `report.pdf` and `archive.zip` objects under the user/analysis/revision
paths. Test Open, analytics, comparison, PDF, ZIP, and CSV. Sign out and verify
a second user cannot see the first user's rows.

## What is saved

Every accepted Analyze submission gets a new ID, including repeat submissions. Typing into the geocoder is map navigation. A row stores the exact request, geometry, years, status, source mode and results. The private ZIP contains processed images, pixel arrays, metadata, labels, metrics, hotspots and the blind review sheet. Uploaded validation data and generated timelines trigger refreshed snapshots. Previous versions remain in Storage. History links to the latest completed version. Raw satellite catalogs, chat messages and unsent edits are excluded.

The local cache for cloud jobs is backend/.terralens-private, excluded from Git and Docker. A completed job can reopen on a new server. Existing backend/data files remain where they are. Some old generated files and PDFs are already in the GitHub repository. Review those separately for privacy. The new ignore rules cannot remove existing Git history.

To import a trusted, complete local folder belonging to your account, run this in backend. Supply the folder ID from your own laptop. Each run makes a separate copy. A downloaded GitHub folder without pixels.npz cannot recreate a full analysis. The importer rejects incomplete folders and preserves the source. If a report.pdf exists it is also included as original_report.pdf in the imported ZIP.

~~~powershell
.\venv\Scripts\python.exe import_local.py ".\data\YOUR_ANALYSIS_ID"
~~~

## Deployment and limits

Set the backend variables from backend/supabase.env.example in the backend host, add APP_ENV=production and include your exact Vercel HTTPS origin in ALLOWED_ORIGINS. Set the frontend variables from frontend/supabase.env.example in Vercel with NEXT_PUBLIC_API_URL set to the actual HTTPS FastAPI origin. Redeploy both. No service secret belongs in the frontend. Local mode is for development only and has no user isolation.

Use one long-running FastAPI worker for this version. Interrupted jobs are
marked failed and must be rerun. Failed multipart-equivalent uploads can leave
orphaned private revisions. The default archive limit is 48 MiB and can be
configured with `SUPABASE_ARCHIVE_MAX_BYTES` (maximum 128 MiB). Monitor quota and
local disk use; no automatic deletion is configured. Set rate limits before
opening the service to public signups.

## Checks

Offline backend tests use mocked Supabase responses; they do not prove live
cloud connectivity. Live storage writes and signed-in browser verification
require a valid backend `sb_secret_` key and an Auth user. To rerun offline
backend tests, run them from `backend` in a PowerShell terminal with local mode
explicitly selected.

~~~powershell
$env:STORAGE_MODE="local"
$env:APP_ENV="test"
$env:DATA_MODE="simulated"
$env:CACHE_ENABLED="false"
.\venv\Scripts\python.exe -m unittest discover -v
~~~

After verification, review git status and commit only the integration changes. Do not stage generated data or environment files.
