# Veyra 4.3 · Integración de escritorio Tauri 2

## Incorporado

- Pantalla nativa de inicio visible desde que se crea la ventana; el backend arranca en un hilo separado, por lo que ya no deja una ventana vacía mientras responde.
- Estados de inicio comunicados desde Rust: preparación, backend, espera de servicios, conexión, listo y error.
- Tiempo de espera del backend de hasta 120 segundos, con progreso actualizado durante la espera.
- Botones de reintento y apertura de la carpeta de registros cuando el inicio falla.
- Controles de ventana en la pantalla de inicio y en el espacio principal.
- Maximizar/restaurar, minimizar, cerrar y pantalla completa (F11).
- Tamaño y estado maximizado de la ventana guardados en `data/window-state.ini`, sin tocar preferencias, Telegram, credenciales o biblioteca.
- La interfaz del backend HTTP tiene una capability remota exclusiva para `127.0.0.1:8765` y `localhost:8765`, limitada a `core:default`; el permiso del plugin shell permanece en la capability del contenido local de arranque.
- En desarrollo, Deno se inicia en segundo plano sin CMD y sus registros se escriben en `logs/veyra-backend.log`.
- El sidecar de producción sigue siendo compilable mediante `scripts/build-sidecar.ps1`, pero ya no se compila en cada inicio de desarrollo.

## Inicio en desarrollo

1. Copia y reemplaza los archivos del parche en la carpeta principal.
2. Inicia con `iniciar-veyra.vbs`.
3. El lanzador ejecuta `cargo tauri dev`; Deno inicia el backend después de abrir la pantalla de inicio.
4. Si falla el backend, usa Reintentar o abre `logs/` desde la misma pantalla.

## Registros

- `logs/desktop-launch.log`: lanzador y salida de Cargo/Tauri.
- `logs/veyra-backend.log`: salida del backend Deno o sidecar.

## Requisitos y pendientes

- El modo desarrollo sigue requiriendo Deno 2.x, Rust/Cargo, Tauri CLI 2 y WebView2.
- La primera compilación Rust posterior a un cambio en `src-tauri` puede tardar; las siguientes aperturas reutilizan la compilación incremental si no cambia el código nativo.
- El modo release necesita el sidecar compilado y debe validarse en Windows.
- El instalador, la bandeja del sistema, la actualización automática y el traslado de datos a AppData siguen aplazados.
