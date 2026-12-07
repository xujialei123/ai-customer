@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal EnableDelayedExpansion
cd /d "%~dp0"

echo.
echo === 重启边端 ===
echo 先停止占用锁的边端进程，再重新启动。
echo 不会用 taskkill /T，不会故意关掉 Chrome。
echo.

set "LOCK=%TEMP%\aic-edge.lock"
if exist "%LOCK%" (
  set /p PID=<"%LOCK%"
  if not "!PID!"=="" (
    echo 正在停止 PID !PID! ...
    taskkill /PID !PID! /F >nul 2>nul
  )
  del /f /q "%LOCK%" 2>nul
  echo 旧进程已清理。
) else (
  echo 未发现运行中的边端锁，直接启动。
)

timeout /t 1 /nobreak >nul

if not exist ".env" (
  echo 缺少 .env，请先双击「首次配置.bat」。
  pause
  exit /b 1
)

findstr /b /c:"EDGE_WORKER_TOKEN=" ".env" >nul 2>nul
if errorlevel 1 (
  echo .env 里没有 EDGE_WORKER_TOKEN，请先双击「首次配置.bat」。
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo 未找到 pnpm。请先安装 Node.js 22+，再执行: corepack enable
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo 缺少 node_modules，请先双击「首次配置.bat」完成安装。
  pause
  exit /b 1
)

echo.
echo 正在启动边端 ...
call pnpm edge
echo.
echo 边端已退出。
pause
