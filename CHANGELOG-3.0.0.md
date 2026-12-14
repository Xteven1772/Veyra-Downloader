# Veyra Studio 3.0.0

## Identidad
- La aplicación pasa a llamarse **Veyra Studio**.
- Eslogan: **Your media, your universe.**
- Nuevo símbolo abstracto tecnológico con paleta violeta/cian.
- Telegram, mini ventana, instaladores y documentación adoptan el nombre Veyra.

## Almacenamiento
- Descargas permanentes de audio y vídeo se separan en `downloads/Audio/` y `downloads/Videos/`.
- Las operaciones de Studio crean resultados en `downloads/Estudio/<categoría>/`.
- Edición de metadatos y portadas se guarda dentro de `Estudio/<categoría>/Metadatos/`.
- Los ZIP creados por la aplicación se guardan en `Estudio/Archivos/`.
- El espacio NSFW de Telegram pasa a llamarse `downloads/NSFW/`.
- Carpetas creadas bajo demanda; los archivos antiguos no se mueven automáticamente.
- Las operaciones conservan el original y producen una copia nueva. La interfaz permite conservar ambas versiones, reemplazar el original con respaldo automático o descartar el resultado procesado.

## Compatibilidad y seguridad
- Se mantiene la aplicación local en `127.0.0.1`.
- Se conservan Deno, yt-dlp, FFmpeg, biblioteca, automatizaciones y Telegram.
- No se incluyen `.env`, configuración personal ni descargas en el paquete.
