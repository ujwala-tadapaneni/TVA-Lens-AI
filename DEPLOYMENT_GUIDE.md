# TVA Lens AI — Production Deployment Guide

This guide matches the current monorepo. Do not put private credentials in Git, Render, Vercel, or this file as plaintext committed source. Set secrets in the hosting dashboards only.

Do not create a new Supabase project, table, or bucket. Use the existing `terralens_searches` table and `terralens-private` storage bucket.

## Architecture

| Layer | Platform | Root |
| --- | --- | --- |
| Frontend (Next.js) | Vercel | `frontend` |
| Backend (FastAPI) | Render | `backend` |
| Database / Auth / Storage | Existing Supabase project | — |
| Satellite processing | Google Earth Engine | service account |
| AI assistant | Gemini API | — |

Deploy the backend first so the frontend `NEXT_PUBLIC_API_URL` can point at the live Render HTTPS origin.

---

## Render (backend)

### Service settings

| Setting | Value |
| --- | --- |
| Service type | Web Service |
| Root directory | `backend` |
| Runtime | Python 3 |
| Python version | `3.12.8` (see `backend/runtime.txt`) |
| Build command | `pip install -r requirements-production.txt` |
| Start command | `python -m uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Health check path | `/api/health` |
| Docker (optional) | `backend/Dockerfile` already uses the same start command and `$PORT` |

Do not use a Windows path anywhere. The app resolves storage relative to the backend package directory.

### Required backend environment variables

Set these in the Render dashboard. Values below are names only.

| Name | Production value |
| --- | --- |
| `APP_NAME` | `TVA Lens AI` |
| `APP_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | provided by Render (do not hardcode) |
| `DATA_MODE` | `earthengine` |
| `EE_PROJECT` | Google Cloud project ID registered for Earth Engine |
| `EE_ENABLED` | `true` |
| `EE_TIMEOUT_SECONDS` | `60` |
| `GOOGLE_APPLICATION_CREDENTIALS` | `/etc/secrets/earth-engine.json` |
| `ALLOWED_ORIGINS` | comma-separated HTTPS Vercel origins (see CORS below) |
| `GEMINI_API_KEY` | Gemini API key |
| `GEMINI_MODEL` | optional model override |
| `STORAGE_MODE` | `supabase` |
| `SUPABASE_URL` | existing `https://YOUR_PROJECT.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | existing `sb_publishable_...` key |
| `SUPABASE_SECRET_KEY` | existing server-only `sb_secret_...` key |
| `SUPABASE_ARCHIVE_MAX_BYTES` | `50331648` (or your current limit, max 128 MiB) |
| `CACHE_ENABLED` | `true` |

Local development continues to work with `backend/.env` (`HOST=127.0.0.1`, localhost CORS, optional `STORAGE_MODE=local` or supabase). Do not overwrite local `.env` files from this guide.

### Google Earth Engine on Render

1. In Google Cloud, create (or reuse) a service account that is registered for Earth Engine.
2. Grant Earth Engine access to that service account for `EE_PROJECT`.
3. Download the JSON key **only to your machine**. Never commit it.
4. In Render: Secret Files → add a file named `earth-engine.json` with the JSON contents.
5. Set `GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/earth-engine.json`.

Initialization is non-interactive:

1. Service-account file from `GOOGLE_APPLICATION_CREDENTIALS`
2. Application Default Credentials
3. Existing local Earth Engine user credentials (laptop only)

If Earth Engine fails, the API returns an error. It does **not** silently switch to simulated imagery.

### Ephemeral disk

Render disks are ephemeral. Completed analyses are stored in the existing Supabase database and `terralens-private` bucket. The backend restores archives on demand. Do not rely on `backend/data/` in production.

---

## Vercel (frontend)

### Project settings

| Setting | Value |
| --- | --- |
| Root directory | `frontend` |
| Framework preset | Next.js |
| Build command | `npm run build` (default) |
| Output | Next.js default |
| Node | 20.x or newer (Vercel default is fine) |

### Required frontend environment variables

Set these in Vercel → Project → Settings → Environment Variables (Production).

| Name | Production value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://YOUR_RENDER_SERVICE.onrender.com` (HTTPS, no trailing slash) |
| `NEXT_PUBLIC_SUPABASE_URL` | existing `https://YOUR_PROJECT.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | existing publishable key (`sb_publishable_...`) |
| `NEXT_PUBLIC_USE_MOCK` | `false` |

The frontend never needs `SUPABASE_SECRET_KEY`, Gemini keys, Earth Engine JSON, or the service-role key.

Local development uses `frontend/.env.local`. `NEXT_PUBLIC_API_URL` may fall back to `http://localhost:8000` only when unset. Production non-local API URLs must be HTTPS.

Redeploy the frontend after changing any `NEXT_PUBLIC_*` variable.

---

## CORS

Backend `ALLOWED_ORIGINS` must include every browser origin that will call the API.

Example (replace with your real Vercel domain; keep localhost for mixed local testing if needed):

```text
ALLOWED_ORIGINS=https://YOUR_APP.vercel.app,https://YOUR_CUSTOM_DOMAIN,http://localhost:3000,http://127.0.0.1:3000
```

No spaces unless they are part of the origin. After adding a custom domain, update this variable and restart the Render service.

---

## Supabase Auth URL configuration

In the existing Supabase project (Authentication → URL configuration):

| Setting | Value |
| --- | --- |
| Site URL | `https://YOUR_APP.vercel.app` |
| Additional Redirect URLs | production Vercel URL, preview URLs if used, plus `http://localhost:3000` for local work |

Do not create a second Supabase project. Keep the existing Auth users, `terralens_searches` table, and `terralens-private` bucket.

---

## Local vs production data mode

| Environment | `DATA_MODE` | `STORAGE_MODE` | `NEXT_PUBLIC_USE_MOCK` |
| --- | --- | --- | --- |
| Local laptop | `earthengine` (or `simulated` for offline tests) | `supabase` or `local` | `false` |
| Production | `earthengine` | `supabase` | `false` |

---

## Deployment order

1. Confirm GitHub branch is merged or deployed from `feature/production-deployment` (or main after review).
2. Create the Render web service with the backend settings above. Confirm `GET /api/health` returns JSON (`status` may be `ok` or `degraded` until secrets are complete).
3. Add the Earth Engine secret file and remaining backend env vars. Restart Render.
4. Confirm health: Earth Engine `configured` is true and, after a test, `connected` becomes true.
5. Create the Vercel project with root `frontend` and the frontend env vars.
6. Update Render `ALLOWED_ORIGINS` with the Vercel HTTPS origin.
7. Update Supabase Auth Site URL and redirect URLs.
8. Sign in on production, run a small radius analysis, open history, download a report.

---

## Troubleshooting

| Symptom | Likely cause | What to check |
| --- | --- | --- |
| Browser CORS errors | Frontend origin missing | `ALLOWED_ORIGINS` on Render includes the exact `https://` Vercel origin |
| `NEXT_PUBLIC_API_URL must use HTTPS` | API URL is `http://` to a non-local host | Set `https://...onrender.com` and rebuild Vercel |
| 401 on analyze / history | Auth session or JWT | Supabase Site URL / redirects; user is signed in; Authorization header reaches Render |
| 503 saved analysis storage | Backend secret or bucket | `STORAGE_MODE=supabase`, `SUPABASE_SECRET_KEY` starts with `sb_secret_`, bucket `terralens-private` exists |
| Health `degraded` | Database or storage check failed | `SUPABASE_URL`, secret key, table `terralens_searches`, storage bucket |
| Earth Engine unconfigured | Missing project | `EE_PROJECT` set to the registered GCP project |
| Earth Engine missing_auth | No cloud credentials | Secret file path, `GOOGLE_APPLICATION_CREDENTIALS`, Earth Engine registration of the service account |
| Analyses vanish after Render restart | Expected without restore | Confirm history restore from Supabase; do not use `STORAGE_MODE=local` in production |
| Simulated imagery in production | Wrong data mode | `DATA_MODE=earthengine` and `NEXT_PUBLIC_USE_MOCK=false` |
| Gemini assistant fallback | Missing API key | `GEMINI_API_KEY` on Render |
| Build fails on Vercel | Root directory wrong | Root must be `frontend`, not the repo root |
| Render start fails | Working directory / module | Root `backend`, command `python -m uvicorn main:app --host 0.0.0.0 --port $PORT` |

Health endpoint for probes:

```http
GET /api/health
```

---

## What this repo will not do for you

- Deploy to Render or Vercel (manual dashboard steps)
- Create paid cloud resources
- Rotate leaked historical credentials (do that in Google Cloud / Gemini / Supabase if a scan reports exposure)
- Rewrite Git history
