@echo off
setlocal
REM Stop the edge worker that holds %%TEMP%%\aic-edge.lock
REM Do NOT use taskkill /T (kills Chrome tree). Only kill the lock PID.

set "LOCK=%TEMP%\aic-edge.lock"
if not exist "%LOCK%" (
  echo No lock file. Edge may already be stopped.
  echo Lock path: %LOCK%
  pause
  exit /b 0
)

set /p PID=<"%LOCK%"
echo Lock PID: %PID%
echo Lock file: %LOCK%

if "%PID%"=="" (
  del /f /q "%LOCK%" 2>nul
  echo Cleared empty lock.
  pause
  exit /b 0
)

taskkill /PID %PID% /F >nul 2>nul
if errorlevel 1 (
  echo Process %PID% not running. Removing stale lock.
) else (
  echo Stopped process %PID%.
)

del /f /q "%LOCK%" 2>nul
echo Done. You can start edge again with 启动边端.bat
pause
