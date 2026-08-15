@echo off
chcp 65001 > nul
setlocal

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1"
if errorlevel 1 (
    echo.
    echo [FAILED] Deployment did not complete. Review the error above.
    pause
    exit /b 1
)

echo.
echo [OK] MES is running.
pause
