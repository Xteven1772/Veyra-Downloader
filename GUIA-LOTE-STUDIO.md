# Guía — Veyra Batch Processing Engine

## Procesar varios archivos
1. Abre Studio.
2. En «archivos de origen», selecciona uno o varios elementos con Ctrl o Shift.
3. Elige una operación compatible con todos los archivos seleccionados.
4. Pulsa «procesar selección» o «añadir compresiones a la cola».
5. Abre Cola para ver progreso, cancelar, priorizar o reintentar cada archivo por separado.

Se aceptan hasta 100 archivos en un lote. Cada archivo se convierte en una tarea independiente dentro de la cola compartida, de modo que los límites de concurrencia de Veyra siguen aplicándose. Los resultados se guardan en `downloads/Estudio/`; el original nunca se sobrescribe.

## Compatibilidad
- Audio: MP3, FLAC, M4A, AAC, OPUS, OGG y WAV (según la operación).
- Vídeo: MP4, WebM, MKV, MOV, M4V y AVI.
- Imagen: JPG, JPEG, PNG, WebP, BMP, GIF, TIFF y HEIC (según codecs disponibles en FFmpeg).

Si un formato no es compatible con una operación, se marcará como fallo individual; los otros trabajos del lote continúan.
