# ADR-018 — Respaldo diario completo y restauración probada (RNF-06)

- **Estado:** implementado y ensayado en local (política de producción pendiente)
- **Fecha:** 2026-12-15

## Contexto

RNF-06 exige respaldo diario de la base **y de los archivos**, con restauración probada. Existía `scripts\backup-mariadb.ps1` (dump lógico comprimido con rotación, verificado en restore sobre instancia temporal, runbook DBA), pero el contenido pesado —crudos `.eml`, HTML y blobs en `data/uploads`, ~675 MiB— **no se respaldaba**: una base restaurada sin sus archivos deja el visor y las descargas vacíos. Tampoco había procedimiento de restauración conjunto ni manifiesto que permitiera verificar integridad.

## Decisión

1. **`scripts\backup-pqr.ps1`** crea `data\backups\<AAAAMMDD_HHMMSS>\` con:
   - `db.sql.gz`: `mariadb-dump --single-transaction --quick --routines --triggers --events --hex-blob` comprimido (misma receta verificada del script de solo-base).
   - `uploads.zip`: árbol completo de `data/uploads` (o `UPLOAD_DIR`).
   - `manifest.json`: fecha, base, conteos (`cases`, `email_messages`, `attachments`, `users`), archivos (cantidad/bytes/ruta origen), SHA-256 y tamaño de cada artefacto y commit de git.
   - Retención por antigüedad (`-RetentionDays`, defecto 14) solo sobre carpetas con sello propio.
     Consistencia: se recomienda detener la API/pausar ingesta durante la copia (el dump es transaccional; el ZIP no lo es).
2. **`scripts\restore-pqr.ps1`** con dry-run por defecto: verifica SHA-256 contra el manifiesto y muestra el plan; con `-Apply` restaura la base (debe existir; el usuario `pqr` local no puede crear bases — se documenta), renombra los archivos actuales a `<destino>.pre-restore-<sello>` y expande el ZIP, verificando al final que el conteo de casos coincida con el manifiesto. Acepta `-DatabaseName` y `-UploadsDir` para ensayos sin tocar producción.
3. **Programación diaria:** `scripts\register-backup-task.ps1` registra la tarea «PQR Backup diario» (Windows, 02:00, `StartWhenAvailable`); requiere consola de administrador y no se ejecutó en esta sesión. En Docker/producción el equivalente es un cron del host o del orquestador copiando `db_data`/`uploads_data` con la misma estructura manifiesto+artefactos.
4. El script histórico de solo-base se conserva para respaldos rápidos de desarrollo; el procedimiento operativo pasa a ser el completo.

## Alternativas descartadas

- **Solo copiar el datadir de MariaDB en caliente:** inconsistente sin parada en frío y acopla el respaldo a la versión/motores locales.
- **Respaldo incremental/binlogs PITR:** excede la operación actual (una instancia, respaldo diario exigido por RNF-06); queda como evolución de producción junto a copia fuera del host y cifrado.
- **Restaurar sin manifiesto:** sin hashes ni conteos no hay forma de probar que el ZIP/dump restaurado es el que se tomó; la verificación es parte del entregable.
- **Sobrescribir archivos sin renombrar lo anterior:** un restore erróneo sería irreversible; el renombrado `<destino>.pre-restore-*` conserva la salida.

## Consecuencias

- RNF-06 queda cubierto en mecanismo y probado en local: respaldo real (415 casos, 417 correos, 2.114 adjuntos, 1.544 archivos / 681 MB) y restauración aplicada con conteos y hashes coincidentes, API sana después (`/health/ready` ok). Los artefactos de prueba se eliminaron de la temporal; el respaldo operativo va a `data/backups` (ignorado por git).
- Pendiente de política (no de código): copia fuera del host, cifrado en reposo, responsable, alerta por fallo de la tarea diaria y repetición del ensayo en el servidor destino (MariaDB 11.4/Docker, volumen `uploads_data`). Sin eso, un respaldo solo en disco local no protege ante pérdida del equipo.
- El respaldo completo tarda del orden de minutos por el ZIP de `data/uploads` (CPU de compresión); aceptable en ventana nocturna diaria.

## Verificación (2026-12-15)

- `backup-pqr.ps1` ejecutado contra la base local: carpeta con `db.sql.gz`, `uploads.zip` y `manifest.json` (SHA-256 calculados).
- `restore-pqr.ps1` en dry-run: hashes OK de ambos artefactos, sin escrituras.
- `restore-pqr.ps1 -Apply` sobre la propia base `pqr` (los datos eran idénticos a los respaldados minutos antes) con archivos a carpeta temporal: `casos en base=415 (manifiesto: 415)`, `archivos restaurados=1544 (manifiesto: 1544)`, hashes de archivos muestra idénticos a los originales, `/health/ready` ok. Artefactos temporales eliminados tras la verificación.
