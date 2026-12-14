# Veyra Studio 2.4.1 — Entrega multimedia y categorías GIF

## Telegram
- Los vídeos de publicaciones directas se envían con caption y botones en el propio mensaje multimedia.
- En descargas individuales y playlists, el resto de los archivos se entrega primero y el último vídeo incluye el resumen y los controles.
- Si la entrega finaliza sin errores ni archivos que excedan el límite, se elimina el mensaje temporal de progreso para dejar el mensaje del vídeo como confirmación única.
- La salida de `/comprimir` se entrega con caption y botón para mover el resultado a `NSFW` cuando corresponda; el mensaje temporal de cola se elimina al completar el envío.
- Los vídeos MP4/M4V se envían como vídeo reproducible; WEBM/MKV/MOV/AVI se envían como documento para evitar rechazos de Telegram, conservando caption y botones.
- Se corrige la validación del `Referer` local: admite rutas de páginas locales como `/index.html`, pero rechaza otros orígenes.
- Se evita enviar una reacción GIF adicional cuando el vídeo ya contiene el mensaje final.

## GIF Studio
- Categorías rápidas: Anime, Anime reactions, Anime memes, Personajes anime, Escenas anime, Gaming y Gaming reactions.
- Anime es la categoría inicial y recibe el mayor énfasis visual.
- El backend valida los identificadores de categoría y los traduce a consultas predefinidas de GIPHY.
- Los botones GIF/Sticker conservan la categoría elegida y la paginación.

## Compatibilidad
- Se conserva el Batch Processing Engine 2.4.0, el asistente local de credenciales, el modo exclusivamente local y los permisos explícitos de Deno con `--no-prompt`.

## Límites conocidos
- Telegram no permite adjuntar un teclado inline a un álbum `sendMediaGroup`; por ello el caption y los botones van en el último mensaje de vídeo, no en todos los elementos del álbum.
- GIPHY no ofrece una taxonomía fija que garantice la etiqueta exacta. Los chips ejecutan búsquedas por texto (por ejemplo `anime reaction`) con clasificación G.
- Los archivos que superan el límite de Telegram se conservan localmente y se notifican en el mensaje de estado; no pueden llevar caption porque no se pueden enviar como vídeo.
