# Guía de Workflow Builder

Workflow Builder encadena de 2 a 4 operaciones Studio sobre la salida del paso anterior. Selecciona archivos en el selector múltiple de Studio, define un nombre y los pasos y pulsa **ejecutar workflow sobre selección**. Se admiten hasta 50 archivos por envío.

## Plantillas incluidas
- **Vídeo:** convertir a MP4 H.264 y después comprimir con el preset Studio estándar.
- **Audio:** normalizar a MP3 y convertir a OPUS.
- **Miniatura:** extraer un fotograma de vídeo como JPG y convertirlo a WebP.

Veyra valida la compatibilidad de cada paso con la extensión producida por el anterior antes de añadir trabajos a la cola. Las plantillas personalizadas se guardan en el almacenamiento local del navegador.

## Ejecución y resultados

Cada archivo se procesa como un trabajo de cola independiente; los pasos dentro de ese trabajo se ejecutan en orden y comparten el progreso y la cancelación. Los resultados de cada paso se guardan en `downloads/Studio`; el archivo original no se sobrescribe. Si un paso posterior falla, las salidas de pasos anteriores se conservan para que puedas recuperarlas.

El paso `compress_mp4` de un workflow utiliza el preset Studio estándar (CRF 28). Para compresión con tamaño objetivo de Telegram (hasta 48 MB), utiliza la herramienta independiente **Video Compression**; ese perfil no se selecciona desde Workflow Builder todavía.

La plantilla de miniaturas está pensada para vídeos. El paso `thumbnail` también puede extraer una portada incrustada desde algunos archivos de audio, pero fallará si el archivo no contiene una pista de imagen.
