@echo off
chcp 65001 >nul
set PYTHONUTF8=1
setlocal
REM 只结束占用 aic-edge.lock 的边端进程，不用 taskkill /T，避免误杀 Chrome。

set "LOCK=%TEMP%\aic-edge.lock"
if not exist "%LOCK%" (
  echo 没有锁文件，边端可能已经停了。
  echo 锁路径: %LOCK%
  pause
  exit /b 0
)

set /p PID=<"%LOCK%"
echo 锁内 PID: %PID%
echo 锁文件: %LOCK%

if "%PID%"=="" (
  del /f /q "%LOCK%" 2>nul
  echo 已清除空锁文件。
  pause
  exit /b 0
)

taskkill /PID %PID% /F >nul 2>nul
if errorlevel 1 (
  echo 进程 %PID% 不存在，正在清除过期锁。
) else (
  echo 已停止进程 %PID%。
)

del /f /q "%LOCK%" 2>nul
echo 完成。可再双击「启动边端.bat」或「重启边端.bat」。
pause
