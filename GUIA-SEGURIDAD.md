# Guía de seguridad — Veyra Studio 2.2.0

## Modelo de uso

Veyra Studio funciona exclusivamente en el mismo equipo. El servidor enlaza `127.0.0.1`; no utiliza `0.0.0.0`, no publica URL de red local y no genera QR para otros dispositivos.

Telegram es una integración separada: solo interactúa con los IDs configurados en `telegramAllowedIds`.

## Protecciones activas

- Allowlist estricta de `Host` para `localhost:PUERTO` y `127.0.0.1:PUERTO`.
- Validación de `Origin`, `Referer` y `Sec-Fetch-Site`.
- Content Security Policy y cabeceras anti-framing/MIME sniffing.
- Límites de tamaño declarados para peticiones HTTP.
- Bloqueo de `downloadsDir`, puerto y PIN en el API de ajustes.
- Validación de rutas canónicas y enlaces simbólicos para lecturas y salidas multimedia.
- Secretos omitidos de las respuestas de ajustes.
- Clave GIPHY utilizada desde el backend, no desde el navegador.
- Permisos de directorio/archivo restringidos en sistemas POSIX.

## Uso de forma segura

1. Abre Veyra con `iniciar.bat` y utiliza `http://127.0.0.1:8765`.
2. No configures reenvío de puertos del router hacia el puerto de Veyra.
3. No uses túneles públicos ni proxies inversos para exponer el servidor.
4. No compartas el token de Telegram, GIPHY key, cookies o `data/settings.json`.
5. Configura únicamente tu ID de Telegram en `telegramAllowedIds`.
6. Mantén el proyecto y `data/` en una carpeta privada de tu cuenta de Windows.

## Qué no cubre el modo local

No hay PIN ni autenticación web en localhost. Cualquier otro proceso que ya se ejecute bajo tu cuenta de Windows puede conectarse al puerto local. El modo local protege frente a acceso desde otros equipos y peticiones web de otros orígenes, pero no frente a malware o procesos locales maliciosos con los mismos permisos.

En Windows, los permisos se heredan de la carpeta contenedora. La app no cambia automáticamente las ACL. En Linux/macOS, `data/` se restringe a `0700` y `settings.json` a `0600` cuando el sistema lo permite.
