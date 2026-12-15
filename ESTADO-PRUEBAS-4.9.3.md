# Estado de pruebas — Veyra 4.9.3

## Validado en este entorno

- `node --check` en `public/app.js`, `public/mini.js` y `public/redesign.js`.
- Transpilación sintáctica de 28 archivos TypeScript de `src/` y `tests/`: 0 diagnósticos. Esto no sustituye `deno check` ni una comprobación completa de tipos.
- JSON válido: `deno.json`, `src-tauri/tauri.conf.json` y capacidades de Tauri.
- TOML válido: `src-tauri/Cargo.toml`.
- Versiones sincronizadas en Deno, Tauri y Cargo: `4.9.3`.
- HTML: 305 IDs únicos; sin IDs duplicados y sin referencias `getElementById` ausentes desde `public/app.js`.
- Sin imports remotos (`https:`, `jsr:` o `deno.land`) en `src/` y `tests/`.
- Pruebas aisladas de helpers: detección de TikTok vídeo/Photo/perfil; Instagram posts/reels; parser gallery-dl JSON y JSONL; detección MIME genérico; exclusión de manifiestos HLS/DASH del descargador directo.
- Smoke test con FFmpeg 7.1.5 y archivos sintéticos: MP4 → GIF (palettegen/paletteuse), GIF → MP4 H.264 y MP4 → MP3. FFprobe verificó las salidas como GIF, H.264/MP4 y MP3.
- ZIP de entrega: se validará con `unzip -t` al terminar el empaquetado.

## Pendiente de ejecutar en Windows

- `deno task check`.
- `deno task test`.
- Compilación Cargo/Tauri en modo Release.
- Arranque real del sidecar en una instalación limpia.
- Prueba de yt-dlp con URLs reales de YouTube, X, Instagram y TikTok.
- Prueba de carruseles/Photo con `gallery-dl` instalado y cookies cuando el extractor las requiera.
- Pruebas de cancelación durante descarga directa, gallery-dl y FFmpeg.
- Confirmar que la biblioteca indexa todas las imágenes/vídeos/audio descargados y que la conversión conserva los originales.
- Prueba de Telegram con el bot real del usuario.

## Dependencias y límites conocidos

- Deno, yt-dlp, FFmpeg y FFprobe se deben resolver localmente desde PATH durante el desarrollo.
- `gallery-dl` es opcional para posts de imágenes/carruseles; en desarrollo se detecta desde PATH, raíz del proyecto o `bin/gallery-dl.exe`. No está incluido en este parche.
- YouTube, X, Instagram, TikTok, GIPHY y Telegram requieren acceso de red cuando se usan. El núcleo de biblioteca, cola local y Studio sobre archivos locales no necesitan servicios cloud.
- La compatibilidad de extractores depende de sus versiones, cookies/sesión, región, cambios de las plataformas y permisos de cada publicación. No se garantiza acceso a contenido privado, protegido, DRM, CAPTCHA o no expuesto por la plataforma.
- La protección DPAPI de credenciales, el empaquetado definitivo de motores, instalador y actualizador firmado pertenecen al cierre de Veyra 5.0; este estado no declara esas funciones como completadas.

## Comandos de validación en el equipo de desarrollo

```powershell
deno task check
deno task test
cd src-tauri
cargo check --release
cargo build --release
```
