@echo off
setlocal
cd /d "%~dp0"
if not exist "logs" mkdir "logs"
set "VEYRA_LOG=%~dp0logs\desktop-launch.log"
echo ==== Inicio Veyra 4.3.0 %date% %time% ====>> "%VEYRA_LOG%"
where cargo.exe >nul 2>&1 || (echo [ERROR] Instala Rust y Cargo desde https://rustup.rs/ >> "%VEYRA_LOG%" & exit /b 1)
where deno.exe >nul 2>&1 || (echo [ERROR] Deno 2.x no esta en PATH. Se necesita para el backend en modo desarrollo. >> "%VEYRA_LOG%" & exit /b 1)
if not exist ".env" if exist ".env.example" copy ".env.example" ".env" >nul
rem En desarrollo Tauri inicia el backend con Deno sin generar un sidecar nuevo.
rem La compilacion del sidecar queda reservada para preparar una version empaquetada.
rem El asistente de credenciales es manual: configurar-credenciales.bat (no se abre al iniciar).
cd /d "%~dp0src-tauri"
cargo tauri dev >> "%VEYRA_LOG%" 2>&1
set "RESULT=%ERRORLEVEL%"
echo ==== Veyra finalizo con codigo %RESULT% %date% %time% ====>> "%VEYRA_LOG%"
exit /b %RESULT%
