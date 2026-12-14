# Estado de pruebas — Veyra Studio 4.1.0

## Validaciones realizadas en el entorno de construcción

- `node --check public/app.js` y `node --check public/mini.js`.
- JSON válido en `deno.json`, `data/settings.example.json`, `public/manifest.webmanifest` y archivos de configuración Tauri.
- CSS analizado sin errores de sintaxis.
- HTML: 228 IDs, sin duplicados; 220 referencias `getElementById`, sin referencias ausentes.
- Verificación de versiones sincronizadas en frontend, backend, Deno y Tauri.
- `bundle.active` permanece desactivado: el instalador continúa aplazado.

## Cambios funcionales de esta versión

- Preferencias de apariencia persistentes en el almacenamiento local del WebView.
- Resumen y actividad reciente conectados a la cola y a la biblioteca que comunica el backend.
- Los accesos rápidos navegan a las vistas existentes; no sustituyen ni duplican las funciones multimedia.

## Pendiente de entorno Windows

- `deno check src/server.ts` y `deno test`.
- `cargo check` y `cargo tauri dev` con Rust, WebView2 y Tauri CLI 2.
- Comprobación visual en Windows en escalas DPI y resoluciones diferentes.
- Verificación de persistencia de preferencias después de cerrar y volver a abrir Veyra.

La compilación real de Tauri y las pruebas interactivas de la nueva apariencia no se han ejecutado en este entorno. No se declara generado un instalador ni empaquetado autónomo.
