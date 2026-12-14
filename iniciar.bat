@echo off
setlocal
title Veyra Studio 4.1.0 - Centro Multimedia
cd /d "%~dp0"

where powershell.exe >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Windows PowerShell no esta disponible.
  pause
  exit /b 1
)

if not exist ".env" if exist ".env.example" copy ".env.example" ".env" >nul

echo [CONFIG] Comprobando credenciales locales...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0configurar-credenciales.ps1" -OnlyIfMissing
if errorlevel 1 (
  echo [CANCELADO] Configura las credenciales para continuar.
  exit /b 1
)

where deno >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Deno no esta instalado o no esta en PATH.
  echo Instala Deno desde https://deno.com/ y vuelve a intentarlo.
  pause
  exit /b 1
)
where yt-dlp >nul 2>&1 || echo [AVISO] yt-dlp no esta en PATH. Las descargas no funcionaran hasta instalarlo.
where ffmpeg >nul 2>&1 || echo [AVISO] FFmpeg no esta en PATH. Studio y las tareas multimedia no funcionaran.
where ffprobe >nul 2>&1 || echo [AVISO] FFprobe no esta en PATH. El analisis multimedia estara limitado.

echo Iniciando Veyra Studio 4.1.0...
echo Modo local: solo este equipo puede abrir la interfaz (127.0.0.1).
echo Los permisos declarados se conceden al iniciar; Deno no mostrara preguntas interactivas.
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8765"
deno task start
if errorlevel 1 (
  echo [ERROR] Veyra no pudo iniciar. Revisa las dependencias y el archivo .env.
  pause
)
endlocal
