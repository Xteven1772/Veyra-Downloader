# Almacenamiento de Veyra

`downloads/` es el único directorio raíz de medios del usuario. Las carpetas permanentes se crean únicamente al realizar una operación que las necesita.

- `Audio/`: descargas de audio.
- `Videos/`: descargas de vídeo.
- `Imagenes/`: categoría reservada para descargas y exportaciones de imagen.
- `Estudio/Audio/`, `Estudio/Videos/`, `Estudio/Imagenes/`: resultados procesados por tipo.
- `Estudio/<categoría>/Metadatos/`: copias con metadatos o portada actualizados.
- `Estudio/Archivos/`: paquetes ZIP generados por la aplicación.
- `NSFW/`: archivos que el usuario elige apartar desde Telegram.
- `.telegram-tmp/`: carpeta temporal del bot; se limpia al iniciar y después de entregar archivos.

## Política de versiones
Veyra no sobrescribe el archivo de origen durante una conversión, compresión o edición de metadatos. El resultado se crea como una copia. Al terminar, la interfaz ofrece conservar ambas versiones, reemplazar el original con respaldo automático en `Estudio/Respaldo/` o descartar el resultado. Todas las acciones requieren confirmación.

## Migración desde versiones anteriores
Los archivos que ya estaban en la raíz de `downloads/`, así como las antiguas carpetas `Studio/` y `NSFW +18/`, no se mueven ni eliminan automáticamente. La biblioteca continúa recorriendo subdirectorios y puede seguir encontrándolos. Esto evita una migración destructiva o sorpresiva.
