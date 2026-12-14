# Configuración de Telegram y GIPHY

1. Revoca en BotFather cualquier token que se haya publicado en chats, archivos o repositorios.
2. Ejecuta `iniciar.bat`. En el primer inicio se crea `.env` y se abre en el Bloc de notas.
3. Introduce tu token nuevo y tu ID autorizado:

```dotenv
TELEGRAM_BOT_TOKEN=PEGA_AQUI_EL_TOKEN_NUEVO
TELEGRAM_ALLOWED_IDS=PEGA_AQUI_TU_ID
GIPHY_API_KEY=
PORT=8765
```

4. Guarda `.env` y deja que Veyra inicie.
5. Escribe `/start` al bot desde la cuenta autorizada y luego `/instalar` para consultar `gallery-dl`.

`TELEGRAM_ALLOWED_IDS` admite varios IDs separados por comas, punto y coma o espacios. No compartas `.env`; está excluido de los paquetes de distribución y del control de versiones.

Si modificas `.env` mientras Veyra está abierto, reinicia el servidor para que lea los nuevos valores.
