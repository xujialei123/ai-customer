@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal EnableExtensions
cd /d "%~dp0"
title AIC Edge

echo.
echo === Start AIC Edge ===
echo Make sure Chrome is logged into the platform test accounts.
echo Only one edge process should run on this PC.
echo Folder: "%CD%"
echo.

if not exist "%~dp0.env" (
  echo [ERROR] Missing .env. Run 1-setup.bat first.
  goto END
)

findstr /b /c:"EDGE_WORKER_TOKEN=" "%~dp0.env" >nul 2>nul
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

if not exist "%~dp0pnpm-workspace.yaml" (
  echo [ERROR] Incomplete edge kit: missing pnpm-workspace.yaml
  echo Extract the FULL zip into a folder like D:\aic-edge-win
  echo Do NOT use folder names with parentheses, e.g. "aic-edge-win (2)".
  echo Current folder: "%CD%"
  goto END
)

if not exist "%~dp0apps\rpa-worker\package.json" (
  echo [ERROR] Incomplete edge kit: missing apps\rpa-worker
  echo Re-download from Admin - Edge, extract the whole zip to one folder,
  echo then run 1-setup.bat / 2-start.bat inside that folder.
  echo Current folder: "%CD%"
  goto END
)

if /I "%CD%"=="%~d0\" (
  echo [WARN] Edge kit is at drive root "%CD%"
  echo Prefer a dedicated folder such as %~d0aic-edge-win
)

if not exist "%~dp0node_modules\" (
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
