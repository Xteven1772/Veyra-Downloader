# Veyra 4.9.3 — Media Core: Unified Download & Conversion

## Descargas correlacionadas
- Selección automática de la mejor combinación de formatos publicada por cada extractor; se eliminan los límites artificiales de resolución/FPS y la imposición de MP4 como contenedor.
- Detección de enlaces directos por extensión + Content-Type con descarga en streaming.
- X/Twitter: resolver adjuntos públicos con FxTwitter y descargar imágenes, vídeo y GIF MP4 mediante trabajos cancelables.
- Instagram posts, carruseles y reels: ruta gallery-dl preferente, con fallback a yt-dlp.
- TikTok vídeos con yt-dlp; Photo/slideshows y perfiles con gallery-dl complementario.
- Parser gallery-dl compatible con JSON y JSON Lines, incluidos streams de un solo registro.
- Descargas directas organizadas por plataforma y tipo de medio; no se abre un reproductor de vídeo para imágenes.
- Descargas gallery-dl limitadas a 500 elementos por tarea como protección para perfiles grandes.
- Las galerías se organizan dentro de `Publicaciones/<plataforma>/` y cancelarlas elimina los archivos parciales de esa tarea.
- Los manifiestos HLS/DASH de X no se guardan con una extensión MP4 falsa: se dejan al extractor yt-dlp.
- La preferencia heredada de resolución se normaliza a `best`; no quedan límites 480p/720p/1080p en descargas de vídeo.

## Studio / FFmpeg
- Contratos y pruebas para MP4→MP3, vídeo→GIF con palettegen/paletteuse, GIF→MP4 H.264 y cadenas MP4→GIF→MP4.
- Se amplían las extensiones de entrada reconocidas y se sincronizan con clasificación de biblioteca y MIME.
- Se mantiene el formato de origen en descargas; la conversión local se realiza en Studio.

## Robustez
- Corregido import faltante de `findGalleryDl` en el backend y la lectura de versión desde stdout/stderr.
- La descarga directa mantiene su plaza de concurrencia hasta terminar o cancelarse.
- Las pruebas cubren la selección automática, las plataformas, parser gallery-dl, detección MIME y operaciones encadenadas.

## Dependencias y validación
- yt-dlp sigue siendo el motor principal de vídeo/audio.
- gallery-dl es opcional en desarrollo para posts/carruseles de imágenes; se busca en PATH, raíz del proyecto o `bin/`.
- FFmpeg/FFprobe son necesarios para conversiones y fusión de pistas. En el paquete 5.0 se planifica empaquetar los motores locales.
- La prueba FFmpeg smoke (MP4→GIF→MP4 y MP4→MP3) fue ejecutada en entorno de desarrollo y los archivos se verificaron con FFprobe.
- Deno check/test y compilación Cargo/Tauri Release todavía deben ejecutarse en Windows; no se declaran validados desde este entorno.
