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
  echo 首次启动或配置不完整，请输入管理后台地址和注册令牌。
  echo 令牌在：管理端 → 边端 → 签发令牌（只显示一次）。
  echo.
  "%~dp0node.exe" "%~dp0setup.mjs"
  if errorlevel 1 goto failed
  "%~dp0node.exe" "%~dp0check-config.mjs"
  if errorlevel 1 (
    echo 配置仍不完整，请重新签发令牌后再试。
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
echo AIC Edge 未启动成功，或已退出。
echo 若要重新填写地址/令牌：开始菜单运行「AIC Edge 重新配置」，或删除 %%LOCALAPPDATA%%\AICEdge\.env 后再开。
pause
exit /b 1
