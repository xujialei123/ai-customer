@echo off
setlocal
cd /d "%~dp0\.."

echo.
echo === Edge first-time setup ===
echo Open Admin - Edge - Issue token, then paste the registration token below.
echo.

set "API="
set "TOKEN="
set /p API=Cloud URL (e.g. http://124.70.65.237:8088): 
set /p TOKEN=Registration token: 

if "%API%"=="" (
  echo API URL is empty.
  pause
  exit /b 1
)
if "%TOKEN%"=="" (
  echo Token is empty.
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo pnpm not found. Install Node.js 22+ then: corepack enable ^& pnpm install
  pause
  exit /b 1
)

echo.
echo Exchanging token and writing .env ...
call pnpm edge:enroll -- --api %API% --token %TOKEN%
if errorlevel 1 (
  echo Setup failed.
  pause
  exit /b 1
)

echo.
echo OK. Next time double-click 启动边端.bat
pause
