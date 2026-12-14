# Changelog — Veyra Studio 2.3.0

## Video Compression Engine

- La compresión se ejecuta como trabajo de la cola compartida de Veyra, junto con las descargas yt-dlp.
- Los trabajos de compresión tienen prioridad, cancelación, reintento, persistencia en historial y progreso en tiempo real.
- Perfiles CRF `quality`, `balanced` y `small`.
- Perfil `telegram` mediante codificación H.264 de dos pasadas y objetivo de 8–48 MB (48 MB por defecto).
- FFprobe valida la pista de vídeo, duración y presencia de audio antes de calcular bitrate.
- Comprueba el tamaño final y ajusta el bitrate una vez más si supera el objetivo.
- Los originales no se modifican y las salidas se guardan en `Studio/`.
- El máximo de compresiones concurrentes comparte el límite ya configurado para yt-dlp.

## Telegram

- Nuevo comando `/comprimir <ruta relativa>` para solicitar compresión local con perfil Telegram.
- El bot notifica fallos/cancelaciones y entrega el MP4 si el archivo final no supera 48.000.000 bytes.
- `/instalar` y las mejoras anteriores se conservan.

## Interfaz

- Opciones de perfil, tamaño objetivo y resolución máxima dentro de Studio.
- La compresión se añade a la cola y se supervisa desde el panel Queue.
- Las tareas de compresión se identifican en la lista de trabajos.

## Pendiente de validación en Windows

- `deno task check` y `deno task test` en el equipo de destino.
- Prueba de cancelar una codificación activa y verificar que no quede MP4 parcial.
- Pruebas reales en el bot con un archivo pequeño y otro que supere el objetivo inicial.

## Ajustes de robustez incluidos en el paquete de pruebas

- FFprobe se registra como proceso activo y puede cancelarse durante el análisis previo.
- Se reserva la plaza de concurrencia entre las fases de dos pasadas para evitar que otras tareas excedan temporalmente `maxConcurrent`.
- El perfil Telegram puede realizar hasta dos reintentos adaptativos reduciendo bitrate de vídeo y audio.
- Se añadieron pruebas de helpers para el límite de altura y margen de bitrate.
