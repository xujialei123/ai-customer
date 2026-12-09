@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
title AIC Edge Setup

echo.
echo === AIC Edge First Setup ===
echo Open Admin - Edge - Issue token first.
echo This window will ASK for cloud URL and token next.
echo If it jumps straight to "Press any key", setup FAILED - read errors above.
echo.
echo Folder: "%CD%"
echo.

echo [1/4] Checking Node.js ...
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ not found in PATH.
  echo Install Node.js 22+, open a NEW cmd, run: corepack enable
  echo Then run this bat again. Explorer double-click needs Node on system PATH.
  goto FAIL
)
node -v
echo.

echo [2/4] Checking edge kit files ...
if not exist "%~dp0pnpm-workspace.yaml" (
  echo [ERROR] Incomplete kit: missing pnpm-workspace.yaml
  echo Extract the FULL zip into a folder like D:\aic-edge-win
  echo Do NOT use folder names with parentheses, e.g. "aic-edge-win (2)".
  echo Current folder: "%CD%"
  goto FAIL
)
if not exist "%~dp0apps\rpa-worker\package.json" (
  echo [ERROR] Incomplete kit: missing apps\rpa-worker
  echo Re-download from Admin - Edge and extract the whole package.
  echo Current folder: "%CD%"
  goto FAIL
)
if not exist "%~dp0scripts\edge-first-setup.mjs" (
  echo [ERROR] Incomplete kit: missing scripts\edge-first-setup.mjs
  echo Current folder: "%CD%"
  goto FAIL
)
echo OK
echo.

echo [3/4] Starting setup wizard ...
echo Enter cloud URL ^(admin site root^) and enroll token when prompted.
echo.
node "%~dp0scripts\edge-first-setup.mjs"
set "ERR=!ERRORLEVEL!"
echo.
echo [4/4] Setup exit code: !ERR!
if not "!ERR!"=="0" goto FAIL

echo.
echo Setup OK. Next: login Meituan/Douyin in Chrome, then run 2-start.bat
echo.
pause
endlocal
exit /b 0

:FAIL
echo.
echo ===== SETUP FAILED =====
echo Fix the error above, then run 1-setup.bat again.
echo Tip: rename folder to remove parentheses/spaces, e.g. F:\aic-edge-win
echo Tip: open cmd in this folder and run: 1-setup.bat
echo Current folder: "%CD%"
echo.
pause
endlocal
exit /b 1
