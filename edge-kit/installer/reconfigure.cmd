@echo off
setlocal
chcp 65001 >nul
title AIC Edge 重新配置
set "EDGE_HOME=%LOCALAPPDATA%\AICEdge"
echo.
echo 将重新填写管理后台地址和注册令牌。
echo 请先到管理端 → 边端 → 签发令牌（只显示一次）。
echo.
if exist "%EDGE_HOME%\.env" (
  del /f /q "%EDGE_HOME%\.env" >nul 2>&1
)
"%~dp0node.exe" "%~dp0setup.mjs"
if errorlevel 1 (
  echo 配置失败。
  pause
  exit /b 1
)
echo.
echo 配置完成。可从开始菜单打开 AIC Edge 启动。
pause
exit /b 0
