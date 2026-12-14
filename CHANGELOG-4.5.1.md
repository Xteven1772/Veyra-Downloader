# Veyra 4.5.1 — Mi espacio y permisos nativos

## Mi espacio
- La sección de configuración abre ahora en "Mi espacio" como centro personal de configuración.
- Se puede elegir la sección inicial y recordar la última vista.
- Se puede contraer la navegación principal.
- Se puede mostrar/ocultar la presentación, estadísticas, accesos rápidos y actividad del inicio.
- Se puede reducir el movimiento de la interfaz.
- Las preferencias se guardan automáticamente en `localStorage` bajo `veyra-workspace-preferences`, independientes de Telegram y de la configuración del backend.
- El botón "Personalizar" del inicio abre directamente el espacio personal.

## Corrección Tauri
- Se añade el permiso de aplicación `desktop-preferences` para las llamadas IPC desde `localhost:8765`.
- Se permite explícitamente consultar/guardar `get_desktop_preferences` y `set_close_to_tray`, además de los comandos de inicio/escritorio usados por las vistas remotas.
- `build.rs` vigila también la carpeta `permissions` para regenerar correctamente la autoridad IPC.

## Conservación
- No se modifica el backend multimedia ni el esquema de Telegram.
- No se modifican `.env`, `data/settings.json`, `downloads/` ni la biblioteca.
