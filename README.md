# Veyra 4.3.0 — Your media, your universe.

Veyra es un centro multimedia personal para Windows, ejecutado localmente en `127.0.0.1`. El proyecto combina Deno/TypeScript, HTML/CSS/JavaScript, yt-dlp, FFmpeg y Telegram.

## Veyra 4.1.0 — Personal Workspace Experience

- La pantalla de inicio pasa a ser un dashboard: resumen vivo de la cola, biblioteca y tareas completadas, accesos rápidos y actividad reciente.
- El banner de marca es más compacto y deja de dominar el área de trabajo; se corrigen los márgenes y puntos de quiebre de la ventana de escritorio.
- Nuevo panel de Apariencia con temas Amatista, Aurora y Sakura, color de acento, densidad, escala de interfaz, fondo animado y visibilidad de la ilustración.
- Las preferencias visuales se guardan localmente y se aplican al instante. Se conserva la preferencia compacta heredada.
- Se mantiene Tauri 2 como preview de desarrollo. El instalador y el empaquetado autónomo siguen aplazados intencionalmente.

## Veyra 4.0 — experiencia y escritorio

- Interfaz de escritorio rediseñada con navegación lateral, paneles con mejor jerarquía, diseño adaptable y una ilustración anime-tecnológica original.
- Notificaciones accesibles, mensajes de error más accionables y progreso con fase y métricas legibles.
- Telegram utiliza una voz más consistente, botones de formato más descriptivos y errores explicados en lenguaje natural.
- Las preferencias locales `neon-*` se migran automáticamente a `veyra-*` para conservar favoritos, perfiles y ajustes del navegador.
- Se incorpora un primer shell de desarrollo para Tauri 2. Consulta `TAURI-ROADMAP.md`, `GUIA-IDENTIDAD-VEYRA.md` y `GUIA-PERSONALIZACION-VEYRA.md`.

### Veyra Desktop · Tauri 2

Veyra utiliza una ventana nativa Tauri con controles propios de minimizar, maximizar/restaurar, pantalla completa, arrastre y cierre. Los controles usan la API de ventana de Tauri 2 con permisos explícitos tanto en la pantalla inicial como en el frontend local.

Para iniciar Veyra sin mostrar CMD, abre `iniciar-veyra.vbs`. El lanzador evita duplicados, compila el binario nativo solo cuando faltan cambios o el EXE todavía no existe y luego ejecuta la aplicación directamente; no mantiene el watcher `cargo tauri dev` en segundo plano. Deno 2.x, Rust/Cargo y WebView2 siguen siendo necesarios para este entorno de desarrollo. Al cerrar la ventana, Veyra detiene el backend que inició o adoptó y libera el puerto local 8765. Los registros se guardan en `logs/desktop-launch.log` y `logs/veyra-backend.log`. Esta entrega todavía no activa el instalador ni se considera un paquete portable final.

## Veyra 4.0.0 — nueva identidad y almacenamiento

- Nueva identidad de producto: Veyra.
- La carpeta `downloads/` es el único centro de almacenamiento multimedia del usuario.
- Descargas normales se organizan por `Audio/` y `Videos/`; las ediciones se guardan bajo `Estudio/Audio/`, `Estudio/Videos/` o `Estudio/Imagenes/`.
- Los metadatos y portadas procesados se guardan en `Estudio/<categoría>/Metadatos/`.
- El contenido apartado desde Telegram se guarda en `NSFW/`.
- Las carpetas se crean bajo demanda; no se generan directorios vacíos innecesarios.
- Los originales se conservan: Veyra nunca los reemplaza automáticamente.

## Funciones existentes (base 2.5.0)

- Los vídeos enviados directamente desde publicaciones multimedia ahora incluyen caption y botones de guardar en el mismo mensaje de vídeo.
- En descargas individuales y playlists de Telegram, el último vídeo lleva la confirmación y los botones; si todo se entrega correctamente se elimina el mensaje temporal de progreso.
- Los vídeos comprimidos por `/comprimir` también incluyen la confirmación y el botón de mover a `NSFW` en el propio mensaje multimedia; al enviarse correctamente, se elimina el aviso temporal de cola.
- Los contenedores MP4/M4V se envían como vídeo reproducible; WEBM/MKV/MOV/AVI se envían como documento, manteniendo caption y botones.
- La protección local permite `Referer` del mismo origen con rutas normales como `/index.html` y sigue bloqueando orígenes externos.
- Se evita enviar una reacción GIF adicional cuando el vídeo ya contiene el mensaje final.
- GIF Studio incluye categorías rápidas: Anime (predeterminada), Anime reactions, Anime memes, Personajes anime, Escenas anime, Gaming y Gaming reactions.
- Las categorías se resuelven en el backend local; GIPHY sigue recibiendo búsquedas con clasificación `G`.

## Novedades 2.4.0

- Batch Processing Engine: Studio permite seleccionar hasta 100 archivos y convertirlos en trabajos individuales dentro de la cola compartida.
- Audio, vídeo e imágenes utilizan el mismo control de concurrencia, progreso, cancelación, reintento e historial.
- La compresión de vídeo admite lotes y conserva sus perfiles de calidad/Telegram.
- Cada trabajo indica su posición dentro del lote.
- Asistente gráfico de credenciales para Telegram y GIPHY; los campos secretos aparecen enmascarados.
- `configurar-credenciales.bat` permite modificar las credenciales guardadas.
- El inicio pasa `--no-prompt` a Deno. Las categorías de permisos declaradas en `deno.json` se conceden sin ventanas de confirmación; no se utiliza el atajo `-A`.

## Novedades 2.3.0

- Video Compression Engine integrado en la cola compartida con las descargas.
- Perfiles `quality`, `balanced`, `small` y `telegram`.
- Progreso de FFmpeg en tiempo real, cancelación, prioridad, reintentos e historial mediante la cola existente.
- Perfil Telegram con codificación de dos pasadas, objetivo máximo configurable de 8 a 48 MB, verificación final y hasta dos ajustes adicionales de bitrate/audio.
- FFprobe y FFmpeg se registran como procesos activos; la cancelación puede detener el análisis o la codificación.
- Comando Telegram `/comprimir <ruta relativa>` para comprimir un vídeo de la biblioteca local y recibir el resultado si queda en 48 MB o menos.
- El archivo original no se modifica; las salidas se guardan en `downloads/Estudio/`.
- Control de concurrencia compartido con yt-dlp, para no iniciar más procesos que el máximo configurado.

## Requisitos

- Deno 2.x.
- FFmpeg con `libx264` y AAC habilitados.
- FFprobe (normalmente incluido en el mismo paquete de FFmpeg).
- yt-dlp para las descargas.
- gallery-dl opcional para publicaciones con imágenes.

## Instalación

1. Descomprime el proyecto en una carpeta estable.
2. Instala Deno y FFmpeg y comprueba que `deno`, `ffmpeg` y `ffprobe` se resuelven desde PATH.
3. Ejecuta `iniciar.bat`. Si faltan credenciales de Telegram, aparecerá el asistente gráfico para introducir el token y tu ID; GIPHY es opcional.
4. Para cambiar las credenciales más adelante, ejecuta `configurar-credenciales.bat`.
5. Veyra abre `http://127.0.0.1:8765`.

## Configuración de Telegram

Configura `TELEGRAM_BOT_TOKEN` y `TELEGRAM_ALLOWED_IDS` en `.env`. No incrustes tokens en el código fuente ni compartas el archivo `.env`.

Comandos disponibles: `/start`, `/cola`, `/estado`, `/instalar`, `/comprimir` y `/id`.

Para comprimir desde Telegram, utiliza una ruta relativa a la carpeta de descargas, por ejemplo:

```text
/comprimir Videos/clip.mp4
```

El bot usa el perfil Telegram de 48 MB, conserva el original y envía el resultado solo cuando el archivo final queda dentro del límite de 48.000.000 bytes. El vídeo comprimido incluye su confirmación y el botón de mover a `NSFW` en el mismo mensaje. Si lo supera tras el ajuste de bitrate, avisa y conserva el resultado en `downloads/Estudio/`.

## Herramientas

Consulta `GUIA-LOTE-STUDIO.md` para procesar varios archivos, `GUIA-VIDEO-COMPRESSION.md` para los perfiles de compresión, `GUIA-GIPHY-CATEGORIAS.md` para las búsquedas por categorías, `GUIA-BIBLIOTECA.md` para etiquetas y colecciones, `GUIA-WORKFLOW.md` para cadenas de operaciones y `GUIA-SEGURIDAD.md` para el funcionamiento local y la protección de rutas.

## Pruebas

```powershell
deno task check
deno task test
```

El lanzador ejecuta Deno sin prompts de permisos interactivos. Si falta un permiso que no esté contemplado por las tareas, la operación fallará mostrando un error en lugar de abrir una confirmación inesperada.

La prueba de integración de compresión requiere FFmpeg/FFprobe disponibles. No se declara verificado el servidor completo hasta ejecutar estas tareas en el equipo de destino.

## Datos locales

`data/settings.json`, `data/history.json`, `data/automations.json`, `.env` y `downloads/` contienen estado o datos personales y no deben distribuirse. El ZIP de desarrollo no debe incluir secretos ni contenido de descargas.


## Media Library & Workflow (base 2.5.0)

La biblioteca ahora admite etiquetas, colecciones y notas persistentes en `data/library-index.json`. Studio incorpora Workflow Builder: encadena 2–4 operaciones y procesa cada archivo (hasta 50 por envío) como un solo trabajo de la cola. Incluye plantillas para vídeo (MP4 + compresión estándar), audio (normalización + OPUS) y miniaturas (JPG + WebP). El paso de compresión de Workflow usa el preset Studio CRF 28; el objetivo de tamaño Telegram sigue disponible en Video Compression independiente. Consulta `GUIA-BIBLIOTECA.md` y `GUIA-WORKFLOW.md`.


## Organización de archivos Veyra

```text
downloads/
├── Audio/                 # Descargas de música y audio
├── Videos/                # Descargas de vídeo
├── Imagenes/              # Imágenes (cuando el flujo las clasifique)
├── Estudio/
│   ├── Audio/             # Conversiones, metadatos y portadas
│   ├── Videos/            # Conversiones y compresión
│   ├── Imagenes/          # Edición y exportaciones de imágenes
│   └── Archivos/          # Paquetes ZIP creados por Veyra
└── NSFW/                 # Contenido apartado explícitamente por el usuario
```

Las carpetas se crean cuando una operación las necesita. Las descargas temporales del bot usan `.telegram-tmp/` y se limpian tras el envío; no forman parte de la biblioteca permanente. Los archivos antiguos que ya estuvieran directamente en `downloads/` se mantienen en su sitio para evitar movimientos inesperados.

**Política de originales:** todas las operaciones de edición y conversión generan una copia nueva dentro de `Estudio/`. Al finalizar, puedes conservar ambas versiones, reemplazar el original (Veyra guarda un respaldo en `Estudio/Respaldo/`) o descartar la copia procesada. No hay sobrescritura automática.


## Veyra 4.4.0 — Universe Workspace Rework

- Renovación visual del espacio principal, navegación lateral, herramientas y pantallas secundarias.
- Motivo abstracto de constelación como identidad provisional; preparado para incorporar ilustraciones del usuario más adelante.
- Nueva paleta grafito/violeta, jerarquía tipográfica más sobria y superficies menos recargadas.
- Paleta de comandos con `Ctrl + K`, atajo de ajustes `Ctrl + ,` y barra lateral contraíble (`Alt + Shift + B`).
- Animaciones de entrada puntuales, respetando `prefers-reduced-motion`.
- Reemplazo de Matrix canvas en tiempo real por resplandor CSS opcional de bajo coste.
- Rework de pantalla de inicio para igualar el nuevo lenguaje visual.

No se cambian endpoints, almacenamiento de datos ni credenciales.
