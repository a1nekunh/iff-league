@echo off
rem Starts the local IFF site server (if not already running) and opens the site.
netstat -ano | findstr /C:":8010 " | findstr LISTENING >nul
if errorlevel 1 (
  start "" /min powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8010
  timeout /t 2 /nobreak >nul
)
start "" "http://localhost:8010/"
