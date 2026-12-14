# Veyra Studio 2.2.1

## Configuración local de credenciales
- Añadida plantilla `.env.example` sin secretos.
- `iniciar.bat` crea `.env` local si no existe.
- Las tareas Deno `start` y `dev` cargan `.env`.
- Variables `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_IDS` y `GIPHY_API_KEY` tienen prioridad sobre `data/settings.json`.
- Si las credenciales vienen de `.env`, se mantienen fuera de `settings.json` al guardar preferencias.
- `.env` y otros archivos de entorno quedan excluidos del control de versiones; `.env.example` se conserva.

## Funcionalidades conservadas
- Modo estrictamente local (`127.0.0.1`).
- Comando Telegram `/instalar` y botón de descarga oficial de `gallery-dl`.
- Toolbox, biblioteca, automatizaciones, GIPHY desde backend y protecciones de rutas.

## Seguridad
No se incluyen tokens, IDs personales, cookies ni configuraciones privadas en este paquete.
