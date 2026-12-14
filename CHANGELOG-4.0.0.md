# Veyra Studio 4.0.0 — experiencia, identidad y escritorio

## Experiencia visual
- Rediseño desktop-first con navegación lateral, superficies más claras y jerarquía visual consistente.
- Hero de marca con el eslogan «Your media, your universe» y una ilustración anime-tecnológica original.
- Nuevo sistema visual violeta/cian, estados activos, foco accesible, movimiento reducido y ajustes responsive para móvil.
- Notificaciones toast accesibles para errores de acciones y límites de avisos simultáneos.
- Barras de progreso con valores accesibles, fase actual y métricas legibles.

## Mensajes y continuidad
- Mensajes de error web más claros para problemas comunes de FFmpeg, cookies, restricciones de plataforma, rate limits y fallos del servidor local.
- Errores globales de Telegram traducidos a instrucciones comprensibles, sin exponer detalles técnicos innecesarios.
- Ayuda de Telegram reescrita para explicar formatos, playlists, biblioteca local y opciones de guardado.
- Migración automática de preferencias locales antiguas `neon-*` a `veyra-*`, sin perder perfiles, favoritos ni preferencias existentes.

## Preparación Tauri 2
- Nuevo proyecto inicial `src-tauri/` con configuración de ventana, permisos mínimos y manifiesto de aplicación.
- El shell comprueba `/api/health`, inicia el backend Deno local si no está activo y abre la interfaz en WebView.
- El backend sigue escuchando exclusivamente en `127.0.0.1`.
- Se añade `iniciar-tauri.bat` y `TAURI-ROADMAP.md`.
- Esta versión contiene una preview de desarrollo Tauri; todavía no es un instalador autónomo. El empaquetado del backend como sidecar y la gestión de dependencias se reservan para el siguiente hito.

## Conservación
- No se cambia la estructura de `downloads/` ni se borran archivos personales.
- No se incluyen `.env`, credenciales, ajustes privados ni medios descargados.
- Se conserva el backend Deno/TypeScript y la integración actual de Telegram.
- La cola permite volver a añadir una descarga completada con el mismo enlace y perfil, sin tener que reconstruir la solicitud manualmente.
