@echo off
setlocal EnableExtensions
chcp 65001 >nul
title AIC Edge Reconfigure
set "EDGE_HOME=%LOCALAPPDATA%\AICEdge"
echo.
echo Re-enter admin URL and registration token.
echo Token: Admin - Edge - Issue token (shown once).
echo.
if exist "%EDGE_HOME%\.env" del /f /q "%EDGE_HOME%\.env" >nul 2>&1
"%~dp0node.exe" "%~dp0setup.mjs"
if errorlevel 1 (
  echo Setup failed.
  pause
  exit /b 1
)
echo.
echo Done. Open AIC Edge from the Start Menu to start.
pause
exit /b 0
