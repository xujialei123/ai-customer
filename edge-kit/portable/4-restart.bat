@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title AIC Edge Restart

echo.
echo === Restart AIC Edge ===
echo Stop lock holder, then start again. Will NOT use taskkill /T.
echo.

set "LOCK=%TEMP%\aic-edge.lock"
if exist "%LOCK%" (
  set /p PID=<"%LOCK%"
  if not "!PID!"=="" (
    echo Stopping PID !PID! ...
    taskkill /PID !PID! /F >nul 2>nul
  )
  del /f /q "%LOCK%" 2>nul
  echo Old process cleaned.
) else (
  echo No running edge lock. Starting directly.
)

timeout /t 1 /nobreak >nul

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
  echo [ERROR] pnpm not found. Install Node 22+, then: corepack enable
  goto END
)

if not exist "node_modules\" (
  echo [ERROR] Missing node_modules. Run 1-setup.bat first.
  goto END
)

echo.
echo Starting edge ...
call pnpm edge
echo.
echo Edge process exited.

:END
echo.
pause
endlocal
