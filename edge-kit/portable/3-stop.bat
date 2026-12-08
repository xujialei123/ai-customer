@echo off
chcp 65001 >nul
setlocal
title AIC Edge Stop
REM Kill only the edge PID in aic-edge.lock. Do NOT use taskkill /T (keeps Chrome).

set "LOCK=%TEMP%\aic-edge.lock"
if not exist "%LOCK%" (
  echo No lock file. Edge may already be stopped.
  echo Lock path: %LOCK%
  goto END
)

set /p PID=<"%LOCK%"
echo Lock PID: %PID%
echo Lock file: %LOCK%

if "%PID%"=="" (
  del /f /q "%LOCK%" 2>nul
  echo Cleared empty lock file.
  goto END
)

taskkill /PID %PID% /F >nul 2>nul
if errorlevel 1 (
  echo Process %PID% not found. Clearing stale lock.
) else (
  echo Stopped process %PID%.
)

del /f /q "%LOCK%" 2>nul
echo Done. You can Start or Restart edge now.

:END
echo.
pause
endlocal
