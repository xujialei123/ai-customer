@echo off
setlocal
chcp 65001 >nul
title AIC Edge
set "EDGE_HOME=%LOCALAPPDATA%\AICEdge"
if not exist "%EDGE_HOME%\.env" (
  "%~dp0node.exe" "%~dp0setup.mjs"
  if errorlevel 1 goto failed
)
pushd "%EDGE_HOME%" || goto failed
"%~dp0node.exe" "%~dp0worker.cjs"
set "EDGE_EXIT=%ERRORLEVEL%"
popd
if "%EDGE_EXIT%"=="0" exit /b 0
:failed
echo.
echo AIC Edge did not start or exited with an error.
pause
exit /b 1
