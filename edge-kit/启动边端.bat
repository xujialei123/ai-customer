@echo off
setlocal
cd /d "%~dp0\.."

echo.
echo === Start edge worker ===
echo Make sure Chrome is logged into Meituan / Douyin test account.
echo Only ONE edge worker on this PC.
echo.

if not exist ".env" (
  echo Missing .env. Run 首次配置.bat first.
  pause
  exit /b 1
)

findstr /b /c:"EDGE_WORKER_TOKEN=" ".env" >nul 2>nul
if errorlevel 1 (
  echo Missing EDGE_WORKER_TOKEN in .env. Run 首次配置.bat first.
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo pnpm not found. Install Node.js 22+ then: corepack enable ^& pnpm install
  pause
  exit /b 1
)

call pnpm edge
echo.
echo Edge worker exited.
echo If you saw "already running", close the other edge window or run 停止边端.bat
pause
