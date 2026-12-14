@echo off
setlocal
 title Veyra Studio 4.1.0 - Desktop Preview
cd /d "%~dp0"
where cargo.exe >nul 2>&1 || (echo [ERROR] Instala Rust y Cargo desde https://rustup.rs/ & pause & exit /b 1)
where deno.exe >nul 2>&1 || (echo [ERROR] Deno 2.x no esta en PATH. & pause & exit /b 1)
where powershell.exe >nul 2>&1 || (echo [ERROR] PowerShell no esta disponible. & pause & exit /b 1)
if not exist ".env" if exist ".env.example" copy ".env.example" ".env" >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0configurar-credenciales.ps1" -OnlyIfMissing
if errorlevel 1 exit /b 1
cd /d "%~dp0src-tauri"
cargo tauri dev
if errorlevel 1 (
 echo [ERROR] No se pudo iniciar la vista de escritorio. Consulta TAURI-ROADMAP.md.
 pause
)
endlocal
