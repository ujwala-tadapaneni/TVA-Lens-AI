# TerraLens AI — Deployment Guide

## Local Development (Windows PowerShell)
```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

## Two-Laptop LAN Setup
```powershell
.\venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000
```
Add `http://<FRONTEND_IP>:3000` to `ALLOWED_ORIGINS` in `backend/.env`.

## Docker Build & Run
Never embed personal OAuth tokens or `.env` into Docker images.
```powershell
cd backend
docker build -t terralens-backend .
docker run -p 8000:8000 --env-file .env -v "${PWD}/data:/app/data" terralens-backend
```

## Production Notes (AWS EC2 / Cloud)
- Place behind Nginx/Caddy with HTTPS and strict `ALLOWED_ORIGINS`.
- Use service-account IAM or mounted secret credentials for server-side Earth Engine auth (do not commit keys).
- Persist `backend/data/` on EBS or enable optional S3 backup via `AWS_S3_BUCKET` and `AWS_REGION`.
- Health check endpoint: `GET /api/health`.

