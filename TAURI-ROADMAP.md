# Veyra Studio 4.1 — preparación para Tauri 2

## Qué se incorpora en esta versión

- Proyecto Tauri 2 inicial (`src-tauri/`) con identificador `studio.veyra.desktop`.
- Ventana de escritorio que carga la interfaz local de Veyra.
- El shell comprueba `/api/health`, inicia el backend Deno si no está activo y espera a que responda.
- El backend continúa enlazado exclusivamente a `127.0.0.1`; no se habilita acceso LAN.
- Permisos Tauri mínimos (`core:default`); no se habilitan plugins de shell, filesystem o diálogo de forma indiscriminada.
- La instancia Deno iniciada por el shell se cierra al terminar la aplicación.

## Estado real: preview de desarrollo, no instalador autónomo

Esta integración es un primer shell funcional de desarrollo. Para ejecutar `iniciar-tauri.bat` se necesita:

1. Deno 2.x instalado y disponible en `PATH`.
2. Rust estable y Cargo instalados con `rustup`.
3. La CLI de Tauri 2: `cargo install tauri-cli --version "^2"`.
4. WebView2 Runtime (normalmente ya está en Windows 10/11).
5. Las dependencias multimedia actuales (yt-dlp, FFmpeg/FFprobe; gallery-dl opcional).

La primera compilación necesita conexión para descargar dependencias de Cargo. Ejecuta `iniciar-tauri.bat` para abrir la preview de escritorio. El servidor local conserva la configuración y biblioteca actuales.

## Qué falta para distribuir un instalador independiente

No se debe presentar el preview como un instalador final. Antes de distribuir Veyra como aplicación autónoma hay que:

- Compilar Deno como sidecar de Windows y empaquetarlo con Tauri.
- Resolver la carga de `.env` y los archivos de configuración desde el directorio de datos de usuario, sin incrustar secretos.
- Incorporar yt-dlp y FFmpeg como dependencias gestionadas o proporcionar un asistente de instalación/verificación.
- Elegir un puerto local disponible de forma segura y pasar el puerto al sidecar.
- Añadir migración de datos, cierre ordenado, logs rotativos y recuperación ante cierre inesperado.
- Firmar el instalador y validar el ciclo de actualización.

## Seguridad y arquitectura

La interfaz continúa comunicándose con el backend por HTTP/WebSocket local. No se concede acceso general al sistema de archivos desde el WebView ni se activa un servidor accesible por la red. El siguiente hito es sustituir el lanzamiento de `deno task start` por un sidecar empaquetado y trasladar la configuración mutable a un directorio de datos de usuario.
