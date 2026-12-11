@echo off
setlocal
chcp 65001 >nul
title AIC Edge
set "EDGE_HOME=%LOCALAPPDATA%\AICEdge"
set "NEED_SETUP=1"
if exist "%EDGE_HOME%\.env" (
  "%~dp0node.exe" "%~dp0check-config.mjs"
  if not errorlevel 1 set "NEED_SETUP=0"
)
if "%NEED_SETUP%"=="1" (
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
)
pushd "%EDGE_HOME%" || goto failed
"%~dp0node.exe" "%~dp0worker.cjs"
set "EDGE_EXIT=%ERRORLEVEL%"
popd
if "%EDGE_EXIT%"=="0" exit /b 0
:failed
echo.
echo AIC Edge failed to start or has exited.
echo To reconfigure: Start Menu "AIC Edge Reconfigure", or delete %%LOCALAPPDATA%%\AICEdge\.env then open again.
pause
exit /b 1
