# Veyra 4.4.2 — Corrección del bloqueo de navegación

## Causa corregida
La animación de vistas de `redesign.js` observaba las mutaciones del atributo `class` mediante `MutationObserver`, pero la propia animación agregaba y quitaba una clase en el mismo atributo. Eso generaba un ciclo de mutaciones y callbacks que podía mantener ocupada la interfaz al cambiar de sección.

## Cambios
- Eliminado el `MutationObserver` de animación.
- La animación se ejecuta por el evento explícito `veyra:viewchange`.
- `switchView()` emite el evento una sola vez después de mostrar la vista.
- Se respeta `prefers-reduced-motion`.
- Se añadieron query strings de versión a `app.js` y `redesign.js` para evitar que el WebView reutilice copias antiguas en caché.
- No se modificó la carga automática de GIF Studio ni la categoría Anime.
- No se modificaron backend, Telegram, credenciales ni datos persistentes.
