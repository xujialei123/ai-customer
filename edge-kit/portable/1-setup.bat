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

node scripts\edge-first-setup.mjs
if errorlevel 1 goto END

:END
echo.
pause
endlocal
