# Guía de seguridad — Veyra 4.9.0

## Modelo local

- El servidor Deno enlaza exclusivamente `127.0.0.1`; no escucha en `0.0.0.0` ni expone la interfaz a la LAN.
- Se validan `Host`, `Origin`, `Referer` y `Sec-Fetch-Site` para reducir solicitudes cross-origin y DNS rebinding.
- La API de archivos limita rutas al directorio de descargas y resuelve rutas reales para rechazar traversal y symlinks que escapen de la carpeta autorizada.
- La carpeta `data/` no se puede descargar a través de la API de biblioteca/archivos. Los archivos `.env` también están bloqueados.
- Las respuestas de ajustes y diagnóstico no incluyen valores de tokens ni claves.
- GIPHY y Telegram se consultan desde el backend; las claves no se exponen al JavaScript del cliente.
- Los permisos Tauri remotos se limitan a `http://127.0.0.1:8765/**` y `http://localhost:8765/**`, y no incluyen acceso al plugin shell.
- Antes de adoptar o finalizar un servidor que ya ocupa el puerto 8765, Tauri verifica que la respuesta de salud identifique Veyra, el PID que escucha y la ruta canónica del proyecto.

## Credenciales y datos

- `.env` conserva prioridad sobre la configuración local.
- Las credenciales migradas se guardan separadas en `data/secrets.json`; `data/settings.json` ya no contiene tokens al finalizar la migración.
- **Limitación importante:** `data/secrets.json` está en texto JSON local, no cifrado mediante DPAPI. En Windows hereda los permisos ACL de la carpeta padre. Mantén el proyecto dentro de una carpeta privada de tu usuario y no compartas `data/`, `.env` ni sus respaldos.
- Los perfiles de Mi espacio exportan apariencia y distribución; nunca exportan credenciales ni la ilustración personalizada (esta permanece en el almacenamiento local de la instalación).
- Ajustes, historial, automatizaciones e índice de biblioteca utilizan reemplazos temporales y copias `.bak`. Si un archivo JSON está dañado y la copia tampoco es válida, el original se conserva con sufijo `.corrupt-*` y se informa del problema; no se restablece silenciosamente.
- El historial tiene un máximo de 200 elementos; las automatizaciones hasta 100 reglas.

## Límites del modo local

Localhost no equivale a aislamiento frente a otros procesos del mismo usuario. Otro proceso local con los mismos permisos puede conectarse al puerto. No se proporciona autenticación web/PIN activa en este modo.

YouTube y otros sitios de origen, GIPHY y Telegram requieren Internet cuando se usan. El procesamiento de archivos descargados, la cola, las anotaciones y la configuración permanecen locales.

## Recomendaciones

1. No configures reenvío de puertos del router hacia Veyra.
2. No expongas el backend con túneles o proxies públicos.
3. No compartas `.env`, `data/secrets.json`, sus `.bak`, cookies del navegador o logs sin revisarlos.
4. Mantén `data/` y el proyecto bajo una cuenta de Windows con permisos privados.
5. Guarda una copia de seguridad externa de `data/` y `downloads/` antes de actualizaciones grandes.

## Pendiente para 5.0

DPAPI/Windows Credential Manager para credenciales, actualizador firmado, instalador, notificaciones nativas con identidad de Veyra y pruebas de instalación/actualización en Windows limpio. La línea 4.9.0 no se presenta como instalador ni como cifrado de secretos.
