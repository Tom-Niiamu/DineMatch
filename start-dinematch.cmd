@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required. Install Node.js, then run this launcher again.
  pause
  exit /b 1
)

if not exist "node_modules\.bin\netlify.cmd" (
  echo Installing DineMatch dependencies...
  call npm install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

for /L %%i in (1,1,120) do (
  powershell -NoProfile -Command "try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:8888/' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 (
    start "" "http://127.0.0.1:8888/"
    exit /b 0
  )
  if %%i==1 start "DineMatch Netlify Dev" /min /D "%~dp0" cmd /c "npm run dev"
  timeout /t 1 /nobreak >nul
)

echo DineMatch could not start on port 8888. Check the Netlify Dev window for errors or a port conflict.
pause
exit /b 1
