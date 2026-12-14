# Veyra 4.4.1 — Corrección de navegación e inicialización

## Correcciones
- Los manejadores de navegación se registran antes de esperar la carga de preferencias locales o IndexedDB.
- La recuperación de ilustraciones personalizadas deja de bloquear la inicialización de la interfaz y tiene un tiempo máximo.
- Las solicitudes GET a la API local tienen un timeout de 15 segundos; las operaciones que procesan archivos conservan 5 minutos por defecto.
- La carga de biblioteca ya no silencia los errores: informa al usuario y permite reintentar al volver a la sección.
- El panel de Ajustes deja de depender de `IntersectionObserver`, que podía cerrarlo durante la apertura. Se simplificó su ciclo abrir/cerrar y se conserva la navegación por pestañas.
- El cambio entre vistas se realiza inmediatamente y las tareas de carga se ejecutan en segundo plano.
- Se conserva la consulta automática inicial a la categoría Anime en GIF Studio.

## Archivos
- `public/app.js` — archivo completo actualizado.

No se modifican backend, credenciales, archivos de datos, biblioteca ni configuraciones de Telegram.
