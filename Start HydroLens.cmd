@echo off
title HydroLens
cd /d "%~dp0"
curl.exe -s -o nul -m 3 http://127.0.0.1:8000/api/v1/assistant/status
if not errorlevel 1 (
  echo HydroLens is already running.
  start "" http://127.0.0.1:8000/
  timeout /t 4 >nul
  exit /b
)
echo Starting HydroLens. Keep this window open: closing it stops the site.
start "" /b powershell -NoProfile -Command "foreach ($i in 1..90) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:8000/api/v1/assistant/status | Out-Null; Start-Process http://127.0.0.1:8000/; break } catch { Start-Sleep 1 } }"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1"
echo.
echo HydroLens has stopped. If there is an error above, copy it before closing this window.
pause
