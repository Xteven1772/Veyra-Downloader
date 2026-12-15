# Veyra Desktop — estado 4.9.0 y alcance 5.0

## Implementado en la línea 4.3–4.9

- Ventana Tauri sin decoraciones del sistema, controles de minimizar/maximizar/restaurar/cerrar, arrastre y pantalla completa.
- Pantalla de inicio con fases de preparación y reintento del backend.
- Backend Deno en segundo plano en modo desarrollo; la ventana Tauri controla su arranque y cierre.
- Sidecar Deno compilable para modo empaquetado mediante `scripts/build-sidecar.ps1`.
- Bandeja del sistema con «Mostrar Veyra» y «Cerrar Veyra completamente».
- Cierre a bandeja configurable, inicio con Windows configurable e inicio minimizado.
- Restauración al ejecutar una segunda instancia y tamaño/estado de ventana persistentes.
- Verificación de identidad y ruta del servidor local antes de adoptar o finalizar un proceso que ya ocupa el puerto 8765.
- Permisos Tauri delimitados por ventanas y orígenes `localhost`.
- Logs rotativos del backend y logs separados de compilación.

## Modo de desarrollo actual

1. Mantén Deno 2.x, Rust/Cargo y WebView2 instalados.
2. Ejecuta `iniciar-veyra.vbs`.
3. El script compila la app nativa solo cuando faltan cambios en sus fuentes/configuración y abre el EXE directamente (sin watcher permanente de Cargo).
4. Tauri presenta la pantalla de inicio, inicia Deno en segundo plano y navega al dashboard cuando `/api/health` confirma que responde el backend de esta carpeta.
5. Los registros están en `logs/desktop-launch.log`, `logs/cargo-build.stdout.log`, `logs/cargo-build.stderr.log` y `logs/veyra-backend.log`.

## Límites actuales (no presentarlos como terminados)

- `bundle.active` sigue en `false`: todavía no hay instalador NSIS listo para distribuir.
- La integración con actualizador Tauri no está añadida. La línea 5.0 debe incorporar firmas, endpoint/manifest de actualización, comprobación de hash, descarga verificada y rollback seguro.
- Las notificaciones usan la API disponible en el WebView cuando el sistema la admite. La integración de notificación nativa Tauri se reserva para el instalador 5.0, porque en Windows la identidad/icono correctos dependen de una app instalada.
- El sidecar se puede compilar, pero su ejecución empaquetada todavía debe validarse en un build Release limpio.
- Deno, Rust/Cargo y WebView2 siguen siendo requisitos del entorno de desarrollo; el usuario final no debería necesitarlos una vez empaquetado el producto 5.0.

## Plan 5.0

- Bundle NSIS y recursos finales (icono, sidecar, licencias y herramientas externas).
- Decidir distribución de yt-dlp, FFmpeg/FFprobe y gallery-dl; comprobar licencias, tamaños, actualizaciones y firmas.
- Migrar el estado de usuario de la carpeta del proyecto a una ubicación estable del usuario (por ejemplo AppData) con migración y respaldo, sin perder la instalación de desarrollo.
- Cifrar credenciales en Windows con DPAPI o el almacén del sistema; `data/secrets.json` de 4.9.0 está separado de los ajustes pero **no está cifrado**.
- Integrar notificaciones nativas, updater firmado, verificación de integridad, actualización manual/automática y recuperación si falla.
- Validar instalación, actualización desde versiones previas, desinstalación y conservación de datos en una VM Windows limpia.
