# Veyra Studio 2.4.0 — Batch Processing Engine

## Novedades
- Audio/Video/Image Studio procesa uno o varios archivos mediante la misma cola compartida.
- Lotes de hasta 100 archivos; cada archivo es un trabajo cancelable, reintentable y con progreso FFmpeg.
- Los trabajos conservan metadatos de lote (posición/total) en la cola.
- La compresión MP4 también admite selecciones múltiples y conserva los perfiles de Video Compression Engine.
- Añadido asistente gráfico de credenciales de Telegram/GIPHY en primer inicio, con campos sensibles enmascarados.
- Añadido `configurar-credenciales.bat` para actualizar las credenciales posteriormente.
- Deno se inicia con `--no-prompt`; se mantienen permisos explícitos de la tarea en lugar de utilizar `-A`.
- Ampliadas las pruebas del plan de operaciones de Studio.

## Límites
- El lote admite 100 archivos por envío.
- El progreso se calcula con FFprobe para audio/vídeo; las operaciones de imagen pueden permanecer en fase de procesamiento hasta terminar por su naturaleza rápida.
- La cola mantiene cada archivo como trabajo individual para permitir cancelar o reintentar uno sin afectar los demás.
- Las credenciales se guardan localmente en `.env`; el archivo está ignorado por Git y no se incluye en el ZIP.
