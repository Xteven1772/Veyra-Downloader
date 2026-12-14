# Veyra 4.1.2 — Recarga de desarrollo

- Añadido control para activar/desactivar recarga automática.
- Monitor de cambios para HTML, CSS, JavaScript y recursos de la interfaz; al guardar cambios detectados, refresca la ventana.
- Monitor de cambios en módulos TypeScript del backend; en la aplicación Tauri solicita reinicio completo para volver a cargar esos módulos.
- Recarga manual de interfaz con botón y `Ctrl + R`.
- Reinicio completo de escritorio con botón y `Ctrl + Shift + R`, confirmado por diálogo.
- La preferencia del modo automático se guarda por separado en `localStorage`.
- Reinicio nativo vía Tauri sin limpiar el archivo de ajustes, tokens de Telegram, credenciales GIPHY, preferencias de apariencia ni datos IndexedDB.

## Alcance

Cambios HTML/CSS/JS y backend Deno en ejecución pueden detectarse al guardar. Cambios en código Rust/configuración nativa de Tauri requieren recompilar la aplicación; recargar/reiniciar no sustituye la compilación.
