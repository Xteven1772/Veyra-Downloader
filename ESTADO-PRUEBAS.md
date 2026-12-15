# Estado de pruebas — Veyra 4.9.0

## Validado estáticamente en el paquete

- `node --check` en los scripts JavaScript de la interfaz.
- Transpilación/análisis sintáctico TypeScript con `tsc --noEmit --noCheck` para fuentes y pruebas (no equivale a `deno check`).
- JSON y TOML parseables.
- 305 IDs HTML únicos; 288 referencias `getElementById` encontradas sin ID ausente.
- Ningún import de aserciones desde `deno.land` o `jsr:` en `src/` o `tests/`.
- El servicio HTTP enlaza a `127.0.0.1`; la matriz de pruebas incluye validación Host/Origin, rutas y enlaces simbólicos.
- Integridad del ZIP de parche.

## Pendiente de ejecutar en Windows

- `deno task check` y `deno task test` con Deno 2.x.
- Compilación Rust/Tauri mediante `iniciar-veyra.vbs`.
- Ejecutar el backend sidecar en Release desde una compilación limpia.
- Probar inicio, cierre, bandeja, autoarranque, inicio minimizado, restauración de instancia única y liberación de puertos.
- Probar descarga, cancelación y reanudación de yt-dlp; conversiones FFmpeg/FFprobe; GIF/GIPHY (requiere clave e Internet); Telegram (requiere bot y red); persistencia de Biblioteca y automatizaciones.

## Limitaciones declaradas

- Credenciales en `data/secrets.json` separadas pero no cifradas con DPAPI.
- Notificaciones nativas con identidad/icono de Veyra pendientes del instalador 5.0.
- `bundle.active=false`; no hay instalador ni updater listo.
