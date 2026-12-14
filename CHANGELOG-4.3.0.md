# Veyra 4.3.0

## Inicio y experiencia de escritorio
- Se incorpora una pantalla de inicio nativa, visible desde el primer momento.
- Se muestran fases y progreso reales del arranque del backend.
- El inicio se ejecuta en un hilo separado; la ventana ya no espera en blanco a que el backend responda.
- El tiempo de espera del backend aumenta hasta 120 segundos, con mensajes de progreso.
- Si el backend falla, la pantalla permite reintentar y abrir la carpeta de registros.
- La ventana recuerda su tamaño y estado maximizado en `data/window-state.ini`.
- Se agrega control de pantalla completa con botón y tecla F11.
- Se separan las capacidades del origen local de la pantalla y las del backend HTTP de localhost.

## Inicio más eficiente
- El lanzador de desarrollo deja de compilar el sidecar en cada apertura.
- El sidecar se compila únicamente cuando se prepara una versión empaquetada, mediante `scripts/build-sidecar.ps1`.
- El lanzador ya no abre el asistente de credenciales en cada inicio; la configuración sigue disponible desde Ajustes o ejecutando `configurar-credenciales.bat` manualmente.
- El backend de desarrollo se inicia directamente con `deno task start` y sin ventana de consola.

## Conservación de datos
- No se migran ni se restablecen preferencias, credenciales, Telegram, biblioteca ni descargas.
- El único dato nuevo persistente es el tamaño/estado de la ventana en `data/window-state.ini`.
