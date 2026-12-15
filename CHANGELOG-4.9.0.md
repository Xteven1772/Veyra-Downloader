# Veyra 4.9.0 — Consolidación local completa

Esta versión integra la línea 4.6 (Media Core), 4.7 (Desktop Experience), 4.8 (Mi espacio avanzado) y 4.9 (Backend local, resiliencia y diagnóstico) sobre la base funcional 4.5.1.

## Media Core

- Cola con estados recuperables y persistencia serializada para evitar escrituras solapadas.
- Tareas activas al cerrar se recuperan como interrumpidas/canceladas y se guardan en el historial.
- Biblioteca con índice de anotaciones, validación de rutas y respaldos.
- Automatizaciones con recuperación `.bak` y persistencia serializada.
- GIF Studio conserva Anime como vista inicial.
- Diagnóstico de yt-dlp, FFmpeg, FFprobe, permisos de escritura y existencia de archivos de estado.

## Desktop Experience

- Bandeja, cierre a bandeja, restauración, salida completa, inicio Windows y minimización inicial.
- Instancia única y gestión del backend por Tauri.
- Identificación del servidor local por PID, aplicación y carpeta de proyecto antes de adoptarlo.
- Ventana con posición/tamaño y estado recordados.
- Lanzador incremental actualizado a la versión 4.9.0 e incluye cambios de permisos Tauri en detección de rebuild.

## Mi espacio avanzado

- Perfiles de espacio guardados localmente, aplicación, eliminación, exportación e importación.
- Exportación limitada a preferencias de apariencia y distribución, nunca credenciales o imágenes de personaje embebidas.
- Controles de navegación, visibilidad de módulos, modo compacto y movimiento reducido.

## Backend y seguridad

- Credenciales separadas del archivo general de preferencias, con `.env` como override.
- Diagnóstico no expone valores de credenciales.
- Reemplazos temporales, `.bak`, restauración y preservación de datos corruptos en archivos de estado.
- Pruebas utilizan `node:assert/strict` para no descargar módulos de aserción externos.
- Mantiene enlace exclusivo `127.0.0.1` y validación de origen/host/rutas.

## Validación

Los chequeos estáticos se documentan en `GUIA-DEPENDENCIAS-4.9.0.md`. Deno runtime/tests, compilación Rust/Tauri y escenarios reales Windows deben ejecutarse en el equipo de destino; no se declaran validados aquí.

## Reservado para 5.0

Instalador NSIS, backend empaquetado final, decisión de incluir herramientas externas, migración de datos a AppData, cifrado de credenciales con DPAPI/almacén del sistema, notificaciones nativas y actualización firmada con verificación de integridad/rollback.
