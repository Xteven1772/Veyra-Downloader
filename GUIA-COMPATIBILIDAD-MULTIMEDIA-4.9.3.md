# Veyra 4.9.3 — compatibilidad multimedia y flujo unificado

## Descargas por plataforma

- **YouTube y sitios soportados por yt-dlp:** Veyra detecta los formatos publicados por el extractor y usa `bestvideo*+bestaudio/best`. No fuerza 480p, 720p, 1080p, FPS ni contenedor MP4. Si la fuente entrega vídeo y audio separados, FFmpeg los fusiona.
- **Instagram (posts, carruseles y reels):** se intenta `gallery-dl` para preservar publicaciones mixtas; si no está disponible o no puede resolver el post, Veyra intenta el extractor normal `yt-dlp`.
- **TikTok vídeo:** se analiza con yt-dlp y se elige automáticamente la mejor combinación disponible.
- **TikTok Photo/slideshow y perfiles:** se intenta gallery-dl, que puede recuperar imágenes y medios publicados. Para una URL de perfil, la cola tiene un límite preventivo de 500 elementos por tarea.
- **X/Twitter:** Veyra intenta resolver los adjuntos públicos mediante FxTwitter y descarga cada imagen/vídeo/GIF como trabajo cancelable de la cola. Si no se resuelve, queda disponible el intento mediante yt-dlp/gallery-dl según el tipo de publicación.
- **Enlaces directos de archivos:** se comprueba extensión y Content-Type antes de enviarlos al descargador de streaming.

La compatibilidad depende de la versión de yt-dlp/gallery-dl, cambios de cada plataforma, cookies válidas, región y permisos de la publicación. No existe una garantía honesta de que todos los tipos de post, directos, historias, cuentas privadas o publicaciones protegidas puedan extraerse: cada extractor solo puede acceder a los medios que la plataforma le expone. Veyra no evita autenticación, DRM, CAPTCHA, privacidad ni restricciones de acceso.

## gallery-dl opcional

Se usa para publicaciones de imágenes y carruseles que no siempre entrega el extractor de vídeo. En desarrollo se puede instalar con `py -m pip install -U gallery-dl`, o colocar `gallery-dl.exe` junto al proyecto o en `bin/gallery-dl.exe`. También puede resolverse desde `PATH`.

Configura las cookies desde Ajustes si la publicación pública requiere sesión. No compartas el archivo de cookies ni lo añadas a paquetes de actualización. En Veyra 5.0 se planificará empaquetar el motor y sus dependencias locales para que el usuario final no tenga que instalar Python.

## Studio: conversiones locales con FFmpeg

Studio trabaja sobre archivos ya guardados en la biblioteca/descargas. No necesita una plataforma externa.

- **MP4/MOV/WEBM y otros vídeos → MP3:** `Extraer audio / convertir a MP3`.
- **Vídeo → GIF:** `Convertir vídeo a GIF optimizado`; FFmpeg usa `palettegen` y `paletteuse` para mejorar los colores.
- **GIF → MP4:** `Convertir GIF animado a MP4`; exporta H.264 compatible y no incluye audio (un GIF no contiene una pista de sonido).
- **Vídeo → MP4/WebM:** conversión o compresión con FFmpeg.
- **Audio → MP3/FLAC/M4A/OPUS:** los formatos de salida usan codificadores compatibles según la operación.
- **Imagen → JPG/PNG/WebP:** conversión y miniaturas.
- **Workflows:** se pueden encadenar 2–4 operaciones; cada paso valida la extensión que produce el anterior antes de entrar en la cola.

Los originales se conservan. Las salidas se escriben en `downloads/Estudio/` y los trabajos comparten la cola, progreso, cancelación e historial.

## Calidad de descarga automática

No hay una selección fija de calidad de vídeo en la interfaz. yt-dlp consulta los formatos que ofrece cada extractor y descarga la mejor combinación disponible. En un sitio que solo publique 720p, esa será la mejor calidad; si ofrece 4K, puede elegirse 4K. La plataforma puede restringir los formatos según la sesión, región o publicación.
