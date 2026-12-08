@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal
cd /d "%~dp0"
title AIC Edge

echo.
echo === Start AIC Edge ===
echo Make sure Chrome is logged into the platform test accounts.
echo Only one edge process should run on this PC.
echo.

if not exist ".env" (
  echo [ERROR] Missing .env. Run 1-setup.bat first.
  goto END
)

findstr /b /c:"EDGE_WORKER_TOKEN=" ".env" >nul 2>nul
if errorlevel 1 (
  echo [ERROR] EDGE_WORKER_TOKEN missing in .env. Run 1-setup.bat first.
  goto END
)

where pnpm >nul 2>nul
if errorlevel 1 (
  where node >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] Node.js / pnpm not found. Install Node 22+, then: corepack enable
    goto END
  )
  echo Enabling pnpm via corepack ...
  call corepack enable
  call corepack prepare pnpm@10.29.3 --activate
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] pnpm still not found. Run: corepack enable
  goto END
)

if not exist "node_modules\" (
  echo [ERROR] Missing node_modules. Run 1-setup.bat first.
  goto END
)

call pnpm edge
echo.
echo Edge process exited.
echo If it said another edge is running, close the other window or use 3-stop / 4-restart.

:END
echo.
pause
endlocal
