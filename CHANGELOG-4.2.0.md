# Veyra 4.2.0 — Integración nativa y escritorio

- La ventana de Veyra usa un marco personalizado con controles nativos de minimizar, maximizar/restaurar y cerrar.
- Se incorpora arrastre de ventana y doble clic en la barra de título para maximizar/restaurar.
- El backend de desarrollo se inicia oculto, sin ventana CMD, y registra su actividad en `logs/veyra-backend.log`.
- Se incorpora la compilación del backend Deno como sidecar Windows x64 y su ciclo de vida mediante Tauri Shell para el modo empaquetado.
- Se restringe el permiso de ejecución a ese sidecar concreto.
- Se añade el lanzador VBS `iniciar-veyra.vbs`, que oculta la consola de desarrollo y muestra un aviso solo si ocurre un error.
- La configuración de usuario permanece en las mismas ubicaciones: `data/`, `downloads/` y `.env`. No se reinicia ni migra Telegram, tokens, perfiles ni biblioteca.
- No se activa todavía el instalador ni el actualizador.

## Validación

- Validación estática de JavaScript, JSON, estructura de HTML y contenido del ZIP.
- No fue posible ejecutar Deno/Rust/Tauri en el entorno de generación; la compilación nativa final requiere la prueba en Windows del usuario.
