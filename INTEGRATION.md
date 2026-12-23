# TerraLens AI Integration

## Frontend

`frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_USE_MOCK=false
```

The frontend:

1. POSTs `location`, `latitude`, `longitude`, `start_year`, `end_year`, `radius_km`, and optional `geometry`.
2. Stores `analysis_id` from HTTP 202.
3. Polls `/api/status/{analysis_id}` every 3 seconds.
4. Stops on `completed` or `failed`.
5. Retrieves results and hotspots.
6. Resolves backend `/outputs/...` and report URLs against `http://localhost:8000`.
7. Supports `latest_available: true` and displays the returned acquisition window.

## Backend

Required CORS origins:

```env
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

Backend live configuration is stored in `backend/.env` and loaded by `config.py`.

## Commands

Backend:

```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd frontend
npm run dev
```

URLs:

- Frontend: http://localhost:3000
- Backend: http://localhost:8000
- Swagger: http://localhost:8000/docs
- OpenAPI: http://localhost:8000/openapi.json
