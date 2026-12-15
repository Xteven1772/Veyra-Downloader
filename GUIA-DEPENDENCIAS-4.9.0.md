# Dependencias y matriz local — Veyra 4.9.0

## Núcleo

| Componente | Uso | Requerido en desarrollo | Red durante el uso |
|---|---|---:|---|
| Deno 2.x | Backend TypeScript y pruebas | Sí | No para el núcleo; sí para integraciones externas |
| Rust + Cargo | Compilar y ejecutar Tauri | Sí | Solo al descargar crates si el cache no existe |
| WebView2 Runtime | Interfaz de escritorio Windows | Sí | No después de instalado |
| yt-dlp | Descarga de vídeo/audio | Sí para descargas | Sí, accede al sitio de origen |
| FFmpeg | Conversión y compresión | Sí para Studio | No para archivos locales |
| FFprobe | Metadatos multimedia | Sí para análisis | No para archivos locales |
| gallery-dl | Fuentes compatibles de imágenes | Opcional | Sí |
| GIPHY API | Búsqueda de GIF/stickers | Opcional | Sí |
| Telegram Bot API | Envíos y bot | Opcional | Sí |

El código del backend usa imports locales y `node:path`; las aserciones de pruebas usan `node:assert/strict`, por lo que las pruebas ya no requieren descargar módulos de `deno.land/std` o `jsr`.

## Persistencia local

| Archivo | Contenido | Respaldo / recuperación |
|---|---|---|
| `data/settings.json` | Preferencias generales, sin tokens | `.bak`; restauración si JSON queda inválido |
| `data/secrets.json` | Token Telegram, IDs permitidos y clave GIPHY | `.bak`; local sin cifrado DPAPI |
| `data/history.json` | Cola/historial | `.bak`; trabajos activos se convierten a interrumpidos/cancelados |
| `data/automations.json` | Reglas programadas | `.bak`; original corrupto se conserva |
| `data/library-index.json` | Etiquetas, colecciones y notas | `.bak`; original corrupto se conserva |
| `data/desktop-preferences.json` | Bandeja e inicio de Windows | `.bak` y recuperación |
| `data/window-state.ini` | Tamaño y estado de ventana | Estado simple recuperable por valores por defecto |
| `localStorage` WebView | Preferencias visuales, Mi espacio y perfiles | Exportación/importación JSON de Mi espacio |

## Comprobaciones sugeridas en Windows

Desde la raíz del proyecto:

```powershell
deno task check
deno task test
```

Después:

1. Ejecuta `iniciar-veyra.vbs`.
2. En Diagnóstico, comprueba Deno, yt-dlp, FFmpeg, FFprobe y permisos de escritura.
3. Abre GIF Studio y comprueba que Anime aparezca como categoría inicial. Las consultas GIPHY requieren clave/API e Internet.
4. Crea una tarea de descarga, pausa, reanuda, cancela y reinicia Veyra; revisa que el historial refleje el estado interrumpido.
5. Ejecuta una operación de Studio sobre una copia; comprueba que el original se conserva y que la salida aparece en `downloads/Estudio/`.
6. Guarda etiquetas/notas de Biblioteca y reinicia; confirma persistencia.
7. Crea una automatización y comprueba su estado tras reiniciar.
8. Activa/cancela cierre a bandeja, inicio con Windows e inicio minimizado.
9. Ejecuta Veyra dos veces; la segunda debe restaurar la primera ventana.
10. Cierra completamente desde el menú de bandeja y verifica que el puerto 8765 quede libre.

## Estado de validación de esta entrega

- **Validado estáticamente aquí:** sintaxis JavaScript, sintaxis TypeScript sin comprobación de tipos Deno, JSON/TOML parseables, unicidad de IDs, referencias `getElementById`, ausencia de imports de aserción remotos e integridad del parche ZIP.
- **Pendiente en PC Windows:** `deno check`, `deno test`, compilación Cargo/Tauri, sidecar Release, ciclo real de bandeja/instancia única/autoarranque y flujo de cada motor multimedia.
- **Pendiente 5.0:** instalador, firma de binarios, actualización segura/rollback, DPAPI, notificaciones nativas con identidad instalada y migración de datos a AppData.
