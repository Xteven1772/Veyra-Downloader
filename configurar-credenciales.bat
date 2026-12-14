@echo off
title Veyra Studio - Credenciales
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0configurar-credenciales.ps1"
if errorlevel 1 (
  echo No se guardaron las credenciales.
  pause
  exit /b 1
)
echo Credenciales guardadas en .env.
pause
