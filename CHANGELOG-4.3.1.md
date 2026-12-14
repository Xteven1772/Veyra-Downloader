# Veyra 4.3.1 — Controles de ventana y ciclo de vida

- Se habilitaron permisos explícitos de Tauri para minimizar, maximizar/restaurar, cerrar y arrastrar la ventana.
- Los controles de escritorio y de la pantalla de inicio usan la API oficial de ventanas de Tauri 2.
- Se añadió arrastre manual de la barra, incluido el contenido de texto/logotipo, y doble clic para maximizar/restaurar.
- El cierre de la ventana detiene el backend administrado por Veyra.
- En desarrollo, Veyra inicia Deno directamente en vez de usar `deno task`, para que el proceso del servidor se pueda terminar como un solo árbol.
- Si encuentra un backend Veyra anterior escuchando en el puerto 8765, lo adopta y registra su PID para detenerlo al cerrar.
- El lanzador VBS evita abrir instancias duplicadas.
- Cargo vuelve a procesar explícitamente capacidades y recursos de la pantalla de inicio cuando cambian.
- El lanzador ya no deja vivo `cargo tauri dev`: compila incrementalmente el binario Rust solo cuando cambian los archivos nativos y luego ejecuta el EXE directamente.
- No se modifican `.env`, credenciales, perfiles, datos, biblioteca ni descargas.

## Verificación pendiente

La compilación final de Rust/Tauri debe probarse en Windows con el entorno del proyecto.
