# Guía de herramientas — Veyra Studio 2.3.0

## Studio multimedia

Selecciona un archivo de la biblioteca y elige una operación. Las tarjetas superiores son accesos rápidos: seleccionan una operación; no la ejecutan automáticamente. Pulsa **ejecutar operación** para crear una copia en `downloads/Studio`. El archivo original se conserva.

### Audio

- **Extraer / convertir a MP3:** genera MP3 VBR de alta calidad.
- **FLAC:** convierte a FLAC; no recupera información perdida en una fuente con pérdida.
- **M4A/AAC:** exporta AAC a 192 kbps.
- **OPUS:** exporta OPUS a 160 kbps.
- **Normalizar volumen:** aplica loudness normalization y exporta MP3.

### Vídeo

- **MP4 H.264:** convierte a H.264 con audio AAC cuando exista.
- **Comprimir MP4:** usa el Video Compression Engine y la cola compartida. Perfiles: calidad alta (CRF 22), equilibrado (CRF 26), tamaño reducido (CRF 30) y Telegram (dos pasadas con objetivo de 8–48 MB). Puedes fijar una altura máxima. La compresión tiene progreso, cancelación y conserva el original.
- **Miniatura:** extrae una imagen JPG del vídeo.

### Imagen

Convierte imágenes compatibles a JPG, PNG o WebP. La conversión procesa el primer fotograma cuando la fuente es animada.

## Metadatos y carátulas

Puedes leer los metadatos con FFprobe y crear copias con título, artista, álbum, género, fecha y comentario. La incrustación de carátulas está habilitada para MP3 y M4A; admite imágenes JPG/JPEG, PNG, WebP y BMP hasta 15 MB.

## ZIP

El empaquetador escribe el ZIP por streaming y no recomprime los medios. Esta versión utiliza ZIP clásico y no soporta ZIP64; evita paquetes de 4 GB o más.

## Funciones especiales

- **Quick Capture:** `Alt + Shift + D` intenta leer un enlace del portapapeles; también puedes arrastrar un enlace al área de descarga. El navegador puede pedir permiso para acceder al portapapeles.
- **Smart Queue:** priorizar una tarea en espera, pausar/reanudar la cola, cancelar y reintentar tareas fallidas o canceladas.
- **Automatizaciones:** enlaces programados una vez, cada día, ciertos días de la semana o a intervalos. Veyra debe permanecer encendido.
- **Veyra Mini:** ventana emergente del navegador para controlar la cola. El proceso principal debe seguir abierto.
- **GIF Studio:** busca GIF y stickers, muestra tendencias, permite paginar, guardar favoritos locales y enviar resultados a Telegram. Requiere API key GIPHY y conexión a Internet.
- **System:** muestra distribución de almacenamiento, posibles coincidencias por nombre/tamaño y estado de dependencias.

## Límites que conviene recordar

- Veyra Mini no instala un icono nativo en la bandeja de Windows.
- Quick Capture no monitoriza el portapapeles continuamente.
- El análisis de duplicados no compara hashes de contenido.
- Las carátulas embebidas solo se añaden a MP3/M4A.
- Las automatizaciones no despiertan el PC ni ejecutan tareas mientras el servidor está cerrado.

## Video Compression Engine 2.3.0

La compresión se ejecuta como un trabajo de cola, junto a las descargas. FFprobe se puede cancelar durante el análisis y FFmpeg publica progreso en tiempo real. Los trabajos comparten `maxConcurrent` con yt-dlp.

El perfil Telegram estima el bitrate, codifica en dos pasadas y verifica el tamaño real. Si supera el objetivo, realiza hasta dos ajustes adicionales de bitrate/audio. Si aun así excede el límite, el archivo queda guardado en `Studio/` y el bot no lo envía. El tamaño objetivo no puede garantizarse para todo material: vídeos muy largos o con bitrate mínimo insuficiente pueden requerir dividir el vídeo.
