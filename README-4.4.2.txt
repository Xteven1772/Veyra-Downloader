VEYRA 4.4.2 — CORRECCIÓN DEL BLOQUEO AL CAMBIAR DE SECCIÓN

Copiar y reemplazar estos archivos dentro de la carpeta principal:
- public/app.js
- public/redesign.js
- public/index.html

Causa: el script de rediseño observaba mutaciones del atributo class en las vistas.
La propia animación agregaba y quitaba una clase en ese mismo atributo, reactivando
el observador y creando un bucle continuo de callbacks al navegar.

Corrección: se eliminó esa observación y ahora app.js emite un evento explícito
veyra:viewchange. La animación se dispara una sola vez por cambio de sección y
respeta la preferencia de movimiento reducido del sistema.

Se mantiene la búsqueda automática de GIF Studio en la categoría Anime.
No se modifican backend, Telegram, tokens, .env, data/ ni downloads/.
