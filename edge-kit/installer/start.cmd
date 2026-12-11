@echo off
setlocal EnableExtensions
chcp 65001 >nul
title AIC Edge
set "EDGE_HOME=%LOCALAPPDATA%\AICEdge"
set "NEED_SETUP=1"
if exist "%EDGE_HOME%\.env" goto check_env
goto need_setup

:check_env
"%~dp0node.exe" "%~dp0check-config.mjs"
if errorlevel 1 goto need_setup
set "NEED_SETUP=0"
goto after_setup

:need_setup
echo.
echo First start or incomplete config. Enter admin URL and registration token.
echo Token: Admin - Edge - Issue token (shown once).
echo.
"%~dp0node.exe" "%~dp0setup.mjs"
if errorlevel 1 goto failed
"%~dp0node.exe" "%~dp0check-config.mjs"
if errorlevel 1 (
  echo Config still incomplete. Issue a new token and try again.
  goto failed
)

:after_setup
pushd "%EDGE_HOME%"
if errorlevel 1 goto failed
"%~dp0node.exe" "%~dp0worker.cjs"
set "EDGE_EXIT=%ERRORLEVEL%"
popd
if "%EDGE_EXIT%"=="0" exit /b 0
REM 78 = cloud rejected worker token; clear local pairing and reconfigure.
if "%EDGE_EXIT%"=="78" (
  echo.
  echo Cloud rejected the worker token. Reconfigure now.
  echo Get a NEW one-time token from Admin - Edge - Issue token.
  echo.
  if exist "%EDGE_HOME%\.env" del /f /q "%EDGE_HOME%\.env" >nul 2>&1
  goto need_setup
)

:failed
echo.
echo AIC Edge failed to start or has exited.
echo To reconfigure: Start Menu "AIC Edge Reconfigure", or delete %%LOCALAPPDATA%%\AICEdge\.env then open again.
echo If you just registered, the one-time token is already used - issue a new token in Admin.
pause
exit /b 1
