# Veyra Studio 4.0.1

## Corrección de compilación Windows/Tauri

- Añadido `src-tauri/icons/icon.ico` con múltiples resoluciones para el recurso de Windows esperado por `tauri-build`.
- Añadido `src-tauri/icons/icon.png` de alta resolución derivado del icono SVG de Veyra.
- Sincronizadas las versiones en Cargo, configuración Tauri, Deno, servidor y scripts de inicio.

El mensaje `package.metadata does not exist` en la salida de `tauri-build` es informativo; el error fatal reportado era que faltaba `icons/icon.ico`.

## Validación

Se validó la existencia y lectura del icono ICO/PNG, el JSON de configuración y la integridad del ZIP. No se pudo compilar Tauri en este entorno; la prueba final corresponde al equipo Windows con Rust, Cargo, Deno, Tauri CLI y WebView2 instalados.
