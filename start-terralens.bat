@echo off
setlocal

set "ROOT=%~dp0"

echo Starting TerraLens AI backend...
start "TerraLens Backend" /D "%ROOT%backend" "%ROOT%backend\venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8000

timeout /t 3 /nobreak >nul

echo Starting TerraLens AI frontend...
start "TerraLens Frontend" /D "%ROOT%frontend" cmd.exe /k "npm run dev -- --hostname 0.0.0.0"

echo.
echo TerraLens AI is starting.
echo Frontend: http://localhost:3000
echo Backend:  http://localhost:8000
echo Swagger:  http://localhost:8000/docs
endlocal
