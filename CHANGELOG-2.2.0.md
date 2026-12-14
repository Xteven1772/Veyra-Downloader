# Cambios — Veyra Studio 2.2.0

## Seguridad y modo local
- Binding exclusivo a `127.0.0.1`.
- Eliminados QR, URL LAN y PIN como mecanismos de acceso.
- Validación estricta de Host, Origin, Referer y Fetch Metadata.
- Cabeceras de seguridad y CSP.
- Protección contra traversal y enlaces simbólicos en rutas de biblioteca y subcarpetas de salida.
- El API web no puede cambiar la carpeta de descargas ni el puerto.
- Las respuestas de configuración omiten secretos.
- GIF Studio usa el proxy local de GIPHY para mantener la API key fuera del navegador.

## Telegram
- `/instalar` y `/install` ofrecen enlaces oficiales de `gallery-dl`.
- En posts solo de imágenes, el último mensaje de imagen contiene el caption y los botones de acción. Telegram no permite `reply_markup` en mensajes de álbum (`sendMediaGroup`).
- Los archivos locales enviados/movidos por el bot se resuelven mediante rutas canónicas.

## Compatibilidad
- Se conserva el modo web local, la cola, Studio, metadatos, ZIP, automatizaciones y Telegram.
- La futura app Tauri no forma parte de esta entrega.
