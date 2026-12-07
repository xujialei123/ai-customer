@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal
cd /d "%~dp0"

echo.
echo === 启动边端 ===
echo 请确认 Chrome 已登录经营宝 / 来客测试账号。
echo 本机同时只能运行一个边端进程。
echo.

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

call pnpm edge
echo.
echo 边端已退出。
echo 若提示「已有边端在运行」，请先关掉另一个黑窗口，或双击「停止边端.bat」/「重启边端.bat」。
pause
