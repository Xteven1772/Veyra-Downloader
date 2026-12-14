# Veyra 4.5.0 — Desktop Workspace

## Cambios
- Configuración pasa de un cajón modal a un espacio de trabajo principal con navegación interna: General, Apariencia, Telegram y Escritorio.
- Se agrega un acceso permanente a Configuración desde la navegación principal.
- Se incorpora una preferencia nativa independiente para ocultar Veyra en la bandeja al cerrar la ventana.
- Se agrega icono de bandeja de Windows con acciones para restaurar Veyra y salir completamente.
- Se integra el icono de la aplicación al paquete de Tauri para que la bandeja disponga de una imagen real.
- Se agrega un control explícito para ocultar la ventana en la bandeja.
- La búsqueda superior permite filtrar la biblioteca desde cualquier sección.
- Studio, GIF Studio, Biblioteca y Cola comparten una barra de navegación de módulos multimedia.
- Las notificaciones de finalización se agrupan en Configuración > Escritorio y avisos.
- Se añaden permisos explícitos para ocultar y restaurar la ventana.
- Se conserva el motor de descargas, FFmpeg, GIPHY, Telegram y las preferencias actuales.

## Persistencia
La nueva preferencia de escritorio vive en `data/desktop-preferences.json`. No modifica `.env`, `data/settings.json` ni los valores de Telegram.

## Verificación
Revisión estática de HTML/JS/JSON/TOML y ZIP. La compilación Rust/Tauri debe validarse en Windows con el toolchain del equipo. La dependencia `serde_json` se declara explícitamente para las preferencias de escritorio.
