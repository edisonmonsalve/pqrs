# ADR-012 — Worker programado de ingesta IMAP

- **Estado:** implementado (operación con buzón real pendiente)
- **Fecha:** 2026-12-15

## Contexto

La ingesta IMAP (ADR-007) solo se disparaba manualmente con `POST /cases/ingest-email` (`cases:create`). Operar el buzón PQR exige sincronización periódica sin intervención de un usuario: el worker programado estaba previsto desde el diseño (`terms`/`mail`), pero no existía. Además, `MailIngestService.run` exigía un `AuthUser` y la auditoría referencia usuarios por FK, así que una corrida automática no podía fingir un usuario.

El entorno local ya tiene credenciales IMAP configuradas; activar un worker por defecto en cuanto existiera la opción habría empezado a consumir un buzón real sin una decisión explícita de operación.

## Decisión

1. **Worker en proceso, opt-in.** `MailIngestWorker` vive dentro de la API (sin una segunda aplicación ni cola externa): `server/src/modules/mail-ingest/mail-ingest.worker.ts`, construido en el contenedor e iniciado desde `main.ts` tras levantar el HTTP. Se habilita solo con `IMAP_WORKER_ENABLED=true` (apagado por defecto) y usa `IMAP_POLL_INTERVAL_SECONDS` (10–86400, defecto 120). Sin IMAP configurado, arranca sin programar nada y lo registra en el log. El disparo manual por endpoint se conserva.
2. **Actor de sistema.** `SYSTEM_INGEST_ACTOR = { id: null, role: null }`: `run()` y los datos de ingesta aceptan actor nulo, que es válido en `audit_events` y `case_events` (columnas anulables con FK `set null`). Un usuario falso violaría la FK de auditoría. La auditoría de cada corrida (`EMAIL_INGEST_RUN`) distingue el origen: `origin: 'MANUAL'` con usuario o `'SCHEDULED'` del worker, con `userAgent: 'pqr-mail-ingest-worker'` y `requestId: ingest-worker-<uuid>` por corrida.
3. **Sin solapes ni paradas abruptas.** Si una corrida sigue en curso, el tick se omite y se registra. `stop()` (en el apagado ordenado de `main.ts`, antes de cerrar la base) detiene el intervalo y espera la corrida en curso. El timer usa `unref()` para no impedir la salida del proceso.
4. **Los fallos no tumban el proceso ni pierden mensajes.** Un error del proveedor (conexión IMAP, etcétera) se registra con `logger.error` y se reintenta en el siguiente tick. Como el cursor UID solo avanza tras ingerir cada mensaje confirmado, una corrida fallida no salta mensajes: el siguiente intento reprocesa desde el último UID confirmado (la idempotencia por Message-ID/huella cubre reintentos).
5. **Primera corrida al arrancar.** Con el worker habilitado se ejecuta una sincronización inmediata al iniciar y luego una cada intervalo. Esto acorta el retraso tras un reinicio sin coste adicional, porque la ingesta es idempotente y parte del cursor.

## Alternativas descartadas

- **Proceso separado / cron del sistema operativo:** duplica despliegue, configuración y credenciales; un worker en proceso dentro del monolito modular basta hasta que el volumen de buzones lo justifique.
- **Cola de trabajos (BullMQ/Redis):** infraestructura nueva sin demanda actual (una sola corrida periódica, ejecución secuencial por buzón).
- **Usuario de sistema en `users`:** crearía una cuenta visible en la administración de usuarios y exigiría rotación de credenciales para un actor que nunca inicia sesión; el actor nulo expresa mejor «lo hizo el sistema».
- **Habilitar por defecto si hay credenciales IMAP:** el equipo ya las tiene en `.env`; el consumo de un buzón real debe ser una decisión operativa explícita (`IMAP_WORKER_ENABLED=true`).

## Consecuencias

- Con `IMAP_WORKER_ENABLED=true`, la API sincroniza el buzón según `IMAP_POLL_INTERVAL_SECONDS` sin intervención humana; el endpoint manual sigue disponible para sincronizar al instante (`origin: MANUAL` en auditoría).
- En despliegues con varias réplicas, cada réplica tendría su worker: la idempotencia (Message-ID/huella y cursor) evita duplicados, pero se desperdicia trabajo concurrente sobre el buzón. Si se escala a réplicas, hay que elegir una sola réplica con worker (o liderazgo); queda documentado aquí.
- El worker no envía alertas por correo ni reintenta dentro de la misma corrida: el reintento es el siguiente tick, y el fallo queda en el log y en la ausencia de avance del cursor.
- La operación con el buzón real de prueba sigue pendiente de decisión (límites, corpus anonimizado, ventana de activación), igual que la configuración SMTP real.

## Verificación (2026-12-15)

- `npm run typecheck` y `npm test` en verde (80 pruebas server): worker deshabilitado/no configurado no programa nada, corridas por intervalo con actor de sistema y contexto de auditoría del worker, `runOnStart`, omisión por corrida en curso, fallo registrado sin detener el intervalo, `stop()` espera la corrida en vuelo e impide ticks posteriores; el servicio registra `actorUserId/actorRole` nulos y `origin: SCHEDULED` con el actor de sistema.
- API en vivo tras la recarga: `/health/ready` responde `ready` con el worker deshabilitado por defecto (sin consumir el buzón IMAP configurado en el entorno local). No se activó contra el buzón real desde esta sesión.
