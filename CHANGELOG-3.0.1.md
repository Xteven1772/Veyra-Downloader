# Veyra Studio 3.0.1 — Telegram UX

## Cambios
- Telegram mantiene un solo GIF de estado por chat. Al comenzar un nuevo estado, elimina el GIF anterior y publica el nuevo.
- Al terminar correctamente una entrega de vídeo, elimina el GIF de carga para dejar visible el vídeo y sus controles.
- Los captions de vídeos y vídeos comprimidos se redujeron a mensajes breves.
- Se simplificaron las confirmaciones de envío para evitar repetir información sobre almacenamiento temporal o copias locales.
- Se conserva la ventana de 10 minutos para guardar archivos temporales desde los botones de Telegram.

## Validación
- Revisión estática de los cambios y estructura del proyecto.
- Pendiente ejecutar `deno check` y `deno test` en un equipo con Deno instalado, además de una prueba real con Telegram y GIPHY.
