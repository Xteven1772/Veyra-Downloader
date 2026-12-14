# Video Compression Engine

## Desde la interfaz web local

1. Abre Studio.
2. Selecciona un vídeo de tu biblioteca.
3. Elige `Comprimir vídeo a MP4`.
4. Selecciona un perfil:
   - **Calidad alta:** CRF 22, preset `slow`, AAC 192 kbps.
   - **Equilibrado:** CRF 26, preset `medium`, AAC 160 kbps.
   - **Tamaño reducido:** CRF 30, preset `veryfast`, AAC 128 kbps.
   - **Telegram:** codificación de dos pasadas con un objetivo de 8–48 MB; 48 MB por defecto.
5. Opcionalmente establece una resolución máxima.
6. Pulsa `añadir compresión a la cola` y observa el progreso en Queue.

## Desde Telegram

Envía al bot:

```text
/comprimir Videos/clip.mp4
```

La ruta es relativa al directorio de descargas. El comando comprueba que el archivo exista y sea un vídeo soportado. El bot añade el trabajo a la misma cola que utiliza la aplicación web. Al finalizar, enviará el resultado si pesa 48.000.000 bytes o menos.

## Cómo funciona el límite Telegram

El perfil calcula un bitrate promedio estimado a partir de la duración y del tamaño objetivo. Reserva margen para audio y contenedor y utiliza H.264 de dos pasadas. Después comprueba el tamaño real. Si el resultado supera el objetivo, reduce el bitrate de vídeo y audio y repite las dos pasadas hasta dos veces.

La codificación es una estimación: algunas escenas complejas, pistas de audio inusuales y metadatos pueden alterar el tamaño. Veyra verifica el archivo final y no lo envía si sigue por encima del límite; lo conserva en `downloads/Estudio/` y lo informa. Vídeos demasiado largos para el bitrate mínimo disponible pueden requerir dividirse antes de enviarlos.

## Seguridad y conservación

- El origen debe estar dentro del directorio de descargas de Veyra.
- Se rechazan rutas que intenten salir de la biblioteca.
- El archivo original no se sobrescribe ni se elimina.
- Los archivos temporales de dos pasadas se eliminan al terminar o cancelar.
- Las compresiones comparten `maxConcurrent` con las descargas, limitando la carga del PC.
- FFprobe y cada fase de FFmpeg cuentan como procesos activos cancelables; la cola reserva el cupo de concurrencia entre fases para no exceder el máximo.

## Requisitos

FFmpeg debe incluir `libx264` y AAC. FFprobe debe estar instalado y accesible desde PATH.
## Envío por Telegram

Cuando `/comprimir` termina y el resultado cabe en el límite de entrega, Veyra envía el MP4 con el texto de confirmación y el botón de acción en el mismo mensaje del vídeo. El original se conserva. Si el resultado supera el objetivo, Veyra no intenta enviarlo: lo mantiene en `downloads/Estudio/` y comunica su ruta.


## Mensaje final en Telegram

Cuando una compresión solicitada desde Telegram termina, el resultado se envía con el texto de confirmación y sus botones en el mismo mensaje multimedia. El aviso inicial de cola se elimina al enviar correctamente el vídeo; si la compresión falla, se cancela o el resultado supera el límite, ese mismo aviso se actualiza con el resultado en lugar de crear otro mensaje de texto.
