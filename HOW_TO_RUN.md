# How to Run TerraLens AI on Windows

## Quick Start

From the repository root, run:

```powershell
.\start-terralens.bat
```

This opens separate backend and frontend terminals.

## Manual Start

Backend:

```powershell
cd TVA-Lens-AI\backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd TVA-Lens-AI\frontend
npm install
npm run dev
```

Open http://localhost:3000.

## Verification

Backend tests:

```powershell
cd TVA-Lens-AI\backend
.\venv\Scripts\python.exe -m unittest discover -s . -p "test_*.py" -v
.\venv\Scripts\python.exe smoke.py
```

Frontend checks:

```powershell
cd TVA-Lens-AI\frontend
npm run lint
npm run build
```
