@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal
cd /d "%~dp0"
title AIC Edge Setup

echo.
echo === AIC Edge First Setup ===
echo Open Admin - Edge - Issue token, then enter URL and token in the next prompts.
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ not found. Install Node, then run: corepack enable
  goto END
)

if not exist "pnpm-workspace.yaml" (
  echo [ERROR] Incomplete edge kit: missing pnpm-workspace.yaml
  echo Extract the FULL zip into a folder like D:\aic-edge-win ^(not D:\ root^).
  echo Current folder: %CD%
  goto END
)

if not exist "apps\rpa-worker\package.json" (
  echo [ERROR] Incomplete edge kit: missing apps\rpa-worker
  echo Re-download from Admin - Edge and extract the whole package.
  echo Current folder: %CD%
  goto END
)

if not exist "scripts\edge-first-setup.mjs" (
  echo [ERROR] Incomplete edge kit: missing scripts\edge-first-setup.mjs
  echo Current folder: %CD%
  goto END
)

node scripts\edge-first-setup.mjs
if errorlevel 1 goto END

:END
echo.
pause
endlocal
