@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal
cd /d "%~dp0"

echo.
echo === 边端首次配置（便携包）===
echo 请打开管理端 - 边端 - 签发令牌，把注册令牌粘贴到下面。
echo.

set "API="
set "TOKEN="
set /p API=云端地址（例如 http://124.70.65.237:8088）: 
set /p TOKEN=注册令牌: 

if "%API%"=="" (
  echo 云端地址不能为空。
  pause
  exit /b 1
)
if "%TOKEN%"=="" (
  echo 注册令牌不能为空。
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请先安装 Node.js 22+，再执行: corepack enable
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo 正在启用 pnpm ...
  call corepack enable
  call corepack prepare pnpm@10.29.3 --activate
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo 未找到 pnpm。请安装 Node.js 22+ 后执行: corepack enable
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo.
  echo 首次安装依赖，可能需要几分钟 ...
  call pnpm install
  if errorlevel 1 (
    echo 依赖安装失败。
    pause
    exit /b 1
  )
)

echo.
echo 正在换取令牌并写入 .env ...
call pnpm edge:enroll -- --api %API% --token %TOKEN%
if errorlevel 1 (
  echo 配置失败。
  pause
  exit /b 1
)

echo.
echo 配置成功。以后日常请双击「启动边端.bat」。
pause
