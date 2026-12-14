# Veyra 4.2.1 — Corrección de compilación

## Corregido
- Las comprobaciones de cancelación en `src/queue.ts` ahora consultan el estado mutable del trabajo mediante `isJobCancelled()`. Esto evita que TypeScript mantenga una inferencia de estado obsoleta a través de operaciones asíncronas, sin cambiar el comportamiento de cancelación.
- La validación de `telegramDefaultProfile` en `src/server.ts` obtiene el identificador permitido directamente desde `PROFILES`, conservando el valor configurado cuando la entrada no coincide.

## Aplicación
Reemplazar únicamente `src/queue.ts` y `src/server.ts` en la carpeta principal de Veyra. No borrar ni reemplazar `.env`, `data/`, `downloads/` ni `logs/`.
