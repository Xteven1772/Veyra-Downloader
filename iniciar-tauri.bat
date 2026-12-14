@echo off
setlocal
cd /d "%~dp0"
if not exist "logs" mkdir "logs"
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0iniciar-tauri.ps1"
set "VEYRA_EXIT=%ERRORLEVEL%"
exit /b %VEYRA_EXIT%
