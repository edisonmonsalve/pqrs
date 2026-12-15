# Runbook DBA — MariaDB de la Plataforma PQR

Guía operativa y registro de diagnóstico de la base local. Aplica al entorno de
desarrollo Windows con MariaDB instalado en `C:\Program Files\MariaDB 13.1` y
datos persistentes en `data\mariadb` (ignorada por Git). En Docker, la imagen
objetivo del proyecto es `mariadb:11.4` LTS.

## Topología local

| Elemento           | Valor                                                              |
| ------------------ | ------------------------------------------------------------------ |
| Servidor           | `mariadbd.exe` (puerto `3306`, escucha solo en `127.0.0.1`)        |
| Datadir            | `data\mariadb\`                                                    |
| Base / usuario app | `pqr` / `pqr` (contraseña en `.env`, no en este documento)         |
| Cliente visual     | HeidiSQL (`127.0.0.1:3306`, usuario `pqr`, base `pqr`)             |
| Log de errores     | `data\mariadb.err.log`                                             |
| Slow query log     | `data\mariadb-slow.log` (umbral `0.5 s`)                           |
| Respaldos          | `data\backups\pqr_AAAAMMDD_HHMMSS.sql.gz`                          |
| Archivos de correo | `data\uploads\` (`.eml`, HTML y blobs de adjuntos; fuera del dump) |
| Salud de la API    | `GET /health/live`, `GET /health/ready` (comprueba `SELECT 1`)     |

La configuración activa del servidor local está en `data\mariadb\my.ini`
(fuera de Git). El contenedor equivalente está en `docker-compose.yml`.

## Diagnóstico inicial y acciones aplicadas

| Hallazgo                                     | Evidencia                                                                                                                                                                                                                                                                                              | Acción                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zona horaria mixta                           | El host estaba en `America/Bogota` (UTC-5), `NOW()` devolvía hora local e `innodb` generaba `CURRENT_TIMESTAMP` local. La app escribía fechas UTC (`timezone: 'Z'`): `refresh_tokens.created_at` quedaba 5 h antes de `expires_at`; `audit_events.occurred_at` no coincidía con `users.last_login_at`. | `my.ini` con `default-time-zone=+00:00`; contenedor con `--default-time-zone=+00:00`; la API fija `SET SESSION time_zone = '+00:00'` al abrir conexiones (`server/src/infra/db/client.ts`). Se corrigieron una sola vez los timestamps históricos generados por BD local (+5 h) en `cases`, `email_messages`, `attachments`, `audit_events`, `refresh_tokens`, `users`, `clients`, `pqr_types`, `settings`, `sla_rules`, `mailboxes`, `radicado_sequences`. Esta corrección no es una migración porque en entornos UTC duplicaría el desplazamiento. |
| Superficie de red amplia                     | `bind_address` nulo (escuchaba en todas las interfaces) y puerto `3306` mapeado a todas las interfaces del host en Docker.                                                                                                                                                                             | `bind-address=127.0.0.1` en local y `127.0.0.1:3306:3306` en Compose.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `LOAD DATA LOCAL INFILE` habilitado          | `local_infile=ON`.                                                                                                                                                                                                                                                                                     | `local_infile=0` en `my.ini` y `--local-infile=0` en Compose.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sin observabilidad de consultas              | `slow_query_log=OFF`, `long_query_time=10`, `performance_schema=OFF`.                                                                                                                                                                                                                                  | `slow_query_log=1`, `long_query_time=0.5`, `slow_query_log_file` en `data\mariadb-slow.log`, `performance_schema=ON`.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Buffer pool pequeño                          | `innodb_buffer_pool_size=128 MB` para una base con ~250 MB de datos y equipo de ~12 GB RAM.                                                                                                                                                                                                            | `innodb_buffer_pool_size=512M`; tablas temporales en memoria a `64M`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Collation del servidor distinta a las tablas | Servidor `utf8mb4_uca1400_ai_ci`; tablas `utf8mb4_unicode_ci`.                                                                                                                                                                                                                                         | `character-set-server=utf8mb4` y `collation-server=utf8mb4_unicode_ci` para alinear nuevos objetos con el esquema.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Índices faltantes en filtros/hilos           | `EXPLAIN` de la bandeja por `classification_status` hacía scan completo (`type=ALL`, 401 filas). Búsquedas de hilo `WHERE message_id IN (...)` y `last_message_id/thread_root_message_id IN (...)` también escaneaban tablas completas; `provider_message_id` no tenía índice.                         | Migración `0001_handy_titanium_man.sql`: `cases_classification_deadline_idx (classification_status, deadline_at)`, `cases_last_message_idx (last_message_id(191))`, `cases_thread_root_message_idx (thread_root_message_id(191))`, `email_messages_message_id_idx (message_id(191))`, `case_responses_provider_message_idx (provider_message_id(191))`. Tras migrar: `range`/`ref`/`index_merge` con 1–2 filas estimadas.                                                                                                                            |
| Sin respaldo automatizado                    | No existía carpeta ni script de respaldo.                                                                                                                                                                                                                                                              | `scripts\backup-mariadb.ps1`: `mariadb-dump` con `--single-transaction`, `--quick`, `--routines`, `--triggers`, `--events`, `--hex-blob`, salida comprimida gzip y rotación (7 por defecto). Verificado: archivo legible, 23 `CREATE TABLE`; con el HTML ya externalizado el respaldo baja de ~172 MB a ~0,62 MB en ~2,8 s.                                                                                                                                                                                                                          |
| HTML de correos inflando la base             | `email_messages` ocupaba ~247,5 MB para 400 correos porque guardaba `body_html` completo (382 correos con HTML, ~241 MiB de texto, imágenes `data:image` base64). Respaldos de ~172 MB comprimidos.                                                                                                    | Migración expand/contract: `0002_left_boomer.sql` agrega `body_html_path`; `npm run db:externalize-email-html` movió los 382 HTML a `data/uploads/<caseId>/<emailId>.html` y limpió `body_html`; `0003_free_baron_strucker.sql` elimina la columna; `OPTIMIZE TABLE email_messages` recuperó espacio. La tabla queda en ~3,8 MB y la base completa en ~5,8 MB de datos + 1,8 MB de índices. Verificación: 2.876 claves referenciadas en BD = 2.876 archivos en disco, 0 faltantes y 0 huérfanos; 18 correos no tenían HTML.                          |
| HTML e imágenes duplicadas en archivos       | Tras externalizar, los 382 HTML pesaban ~235,3 MiB porque 245 correos embebían 2.778 imágenes `data:image` (~226 MiB base64) que repetían adjuntos del mismo correo (169,5 MB binarios). Los 2.094 adjuntos ocupaban 281,9 MiB en archivos por correo, con 723 hashes únicos (265 MiB).                | `npm run db:optimize-email-assets`: 245 HTML reescritos (2.778 imágenes → URLs internas de adjunto, 0 sin coincidencia), HTML 235,3 → 9,4 MiB; 2.094 adjuntos normalizados a 723 blobs por SHA-256 (265 MiB, 16,8 MiB deduplicados). `data/uploads` pasó de 2.876 a 1.505 archivos (675,2 MiB = 400 `.eml` + 382 HTML + 723 blobs), con 0 faltantes, 0 huérfanos y 0 hashes incorrectos. La segunda ejecución hizo 0 cambios. Ver ADR-009.                                                                                                           |
| Tablas y relaciones                          | 23 tablas InnoDB; `mariadb-check` sobre tablas núcleo: `OK`; sin adjuntos, correos ni eventos huérfanos.                                                                                                                                                                                               | Sin cambios. Se ejecutó `ANALYZE TABLE` sobre las tablas con datos tras la migración.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Versión local                                | MariaDB `13.1.2` (línea Innovation, no LTS) frente a `11.4` LTS definida en ADR-002 y Compose.                                                                                                                                                                                                         | Se documenta como brecha de paridad; no se degrada la instancia local con datos existentes. Planificar migración/restauración a 11.4 LTS antes de producción.                                                                                                                                                                                                                                                                                                                                                                                        |

## Operación

```powershell
# Arrancar / detener la instancia local (proceso desacoplado de la sesión)
powershell -ExecutionPolicy Bypass -File .\scripts\start-mariadb.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\stop-mariadb.ps1

# Arranque automático con Windows (consola de administrador, tras detener la instancia)
powershell -ExecutionPolicy Bypass -File .\scripts\register-mariadb-service.ps1

# Respaldo comprimido (conserva 7 por defecto; -Keep N para cambiar retención)
powershell -ExecutionPolicy Bypass -File .\scripts\backup-mariadb.ps1

# Optimizar HTML e imágenes históricos (idempotente; respaldar antes y sin ingesta activa)
npm run db:optimize-email-assets
```

Clientes de línea de comandos (se instalan con MariaDB; no están en `PATH`):

```powershell
$bin = 'C:\Program Files\MariaDB 13.1\bin'

# Estado de tablas núcleo
& "$bin\mariadb-check.exe" --host=127.0.0.1 --user=pqr --password=pqr_dev_password pqr

# Consultas lentas recientes (si hay)
Get-Content .\data\mariadb-slow.log -Tail 80

# Top de sentencias por tiempo acumulado (performance_schema)
& "$bin\mariadb.exe" --host=127.0.0.1 --user=pqr --password=pqr_dev_password pqr -e "
SELECT LEFT(DIGEST_TEXT, 90) AS query, COUNT_STAR AS ejecuciones,
       ROUND(SUM_TIMER_WAIT / 1000000000000, 3) AS total_s
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME = 'pqr'
ORDER BY SUM_TIMER_WAIT DESC LIMIT 10;"

# Tamaño de tablas
& "$bin\mariadb.exe" --host=127.0.0.1 --user=pqr --password=pqr_dev_password pqr -e "
SELECT TABLE_NAME, ROUND(DATA_LENGTH/1024/1024, 2) AS data_mb,
       ROUND(INDEX_LENGTH/1024/1024, 2) AS idx_mb, TABLE_ROWS AS filas_est
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'pqr' ORDER BY DATA_LENGTH DESC;"
```

### Restauración

El respaldo incluye `DROP TABLE IF EXISTS` y `CREATE TABLE`. Para restaurar,
detén la API, respalda el estado actual y ejecuta el dump en una base vacía o
controlada:

1. Descomprime el `.sql.gz` (7-Zip o `System.IO.Compression.GZipStream` de
   PowerShell) a un `.sql`.
2. `& "$bin\mariadb.exe" --host=127.0.0.1 --user=pqr --password=pqr_dev_password pqr --execute="source C:/ruta/respaldo.sql"`.
3. Verifica `/health/ready`, `mariadb-check` y conteos de tablas (`cases`,
   `email_messages`, `users`).

El respaldo lógico de MariaDB **no incluye** los archivos de `data/uploads`
(crudos `.eml`, HTML y blobs de adjuntos); al restaurar en otro entorno hay que
copiar también esa carpeta, o configurar `UPLOAD_DIR` al volumen que corresponda.
Los metadatos y las rutas relativas viven en la base, así que una base sin sus
archivos deja el visor HTML y las descargas sin contenido. Para producción,
respaldar ambos de forma coordinada.

El 2026-12-15 se realizaron dos ensayos de restauración completos en una
instancia MariaDB temporal en el puerto `3307` (datadir temporal, sin tocar la
base local). El primero, previo a la externalización del HTML, cargó con
`exit 0` en 6,1 s y devolvió los conteos originales (`cases=401`,
`email_messages=400`, `attachments=2094`, `users=1`, `case_events=403`,
`settings=4`, `refresh_tokens=40`, `__drizzle_migrations=2`). El segundo, con
el respaldo optimizado de ~0,62 MB, cargó con `exit 0` en 0,8 s y verificó
`cases=401`, `email_messages=400`, `attachments=2094`,
`emails_con_html=382`, `__drizzle_migrations=4` y la ausencia de la columna
`body_html`. Las instancias temporales se detuvieron y eliminaron al finalizar.
Antes de producción debe repetirse con la política de respaldo y retención
final, incluido un responsable y una alerta por fallo.

## Seguridad y pendientes que requieren `root`

El usuario `pqr` solo tiene `ALL PRIVILEGES ON pqr.*` (no privilegios
globales), lo cual es correcto para la app en desarrollo, pero incluye DDL.
Desde la sesión actual no se pudo inspeccionar `mysql.user` ni crear usuarios
porque no se dispone de una contraseña de `root` válida (solo cuentas con
credenciales de aplicación). En una consola de administrador/root:

1. Revisar cuentas y hosts permitidos; eliminar usuarios anónimos o cuentas
   remotas de `root`; confirmar que `root` solo accede localmente.
2. Separar usuarios por mínimo privilegio:
   - `pqr_app@localhost`: `SELECT, INSERT, UPDATE, DELETE ON pqr.*` para la API
     en ejecución.
   - `pqr_migrator@localhost`: `ALL PRIVILEGES ON pqr.*` solo para
     `npm run db:migrate`/seed.
3. Rotar contraseñas de desarrollo/producción y no reutilizar las de `.env`.
4. En producción: TLS obligatorio, `bind-address` restringido, firewall,
   `skip_name_resolve` si los usuarios se definen por IP, y auditoría de
   accesos.

## Rendimiento y datos: recomendaciones

- **HTML e imágenes de correos (resuelto).** El cuerpo HTML ya no se guarda en
  `email_messages`: está en `data/uploads/<caseId>/<emailId>.html` y la base
  solo conserva `body_html_path`. La tabla bajó de ~247,5 MB a ~3,8 MB y el
  respaldo de ~172 MB a ~0,62 MB. El visor pide el HTML bajo demanda con
  `GET /api/v1/cases/:id/emails/:emailId/html`. `npm run db:optimize-email-assets`
  reescribió 245 HTML (2.778 `data:image` → URLs internas de adjuntos, 0 sin
  coincidencia; 235,3 → 9,4 MiB) y normalizó 2.094 adjuntos a 723 blobs
  direccionados por SHA-256 (281,9 → 265 MiB); el visor carga esos adjuntos
  autenticados como `object URLs` antes de mostrar el HTML saneado en el iframe
  `sandbox` (ADR-009). La migración no se ejecuta automáticamente en
  `db:migrate` porque no cambia el esquema: en instalaciones existentes debe
  ejecutarse una vez con respaldo previo y sin ingesta activa; es idempotente.
- **Archivos de correo y respaldo.** `data/uploads` no está en Git y hoy
  tampoco en el dump lógico; el script de respaldo solo cubre MariaDB. Tras la
  optimización son 1.505 archivos / 675,2 MiB (400 `.eml`, 382 HTML y 723
  blobs). Definir copia de esa carpeta (o del volumen `uploads_data`) y su
  retención antes de producción. En Docker, la API usa `UPLOAD_DIR=/app/uploads`
  con el volumen `uploads_data`; en local el valor por defecto es `data/uploads`
  (se puede cambiar con `UPLOAD_DIR`).
- **Búsqueda textual.** Los filtros de la bandeja usan `LIKE '%texto%'`, que no
  puede usar índices B-tree. Si el volumen crece, migrar a índice `FULLTEXT`
  en `cases(subject, sender_email, sender_name, radicado)` y adaptar la
  consulta; para `radicado` puede mantenerse búsqueda por prefijo.
- **Deduplicación por fingerprint.** Se detectó un par de filas con el mismo
  `mailbox_id` + `fingerprint` y `message_id` distinto (dos casos creados para
  el envío duplicado `[PQRS-EXT-2026-0292]`). La ingesta ya consulta
  `message_id_hash` **y** `fingerprint`, y trata `ER_DUP_ENTRY` concurrente
  como duplicado limpiando los archivos recién escritos; el cursor avanza. No
  se borraron los datos históricos duplicados ni se añadió restricción única
  sobre `fingerprint`: queda pendiente decidir con negocio si se fusionan los
  dos casos y agregar el índice único `(mailbox_id, fingerprint)`.
- **Tokens de refresco.** Al diagnóstico había 40 filas: 28 revocadas y 12
  activas, ninguna expirada; los tokens revocados no se purgan. Añadir una
  tarea programada que elimine tokens expirados o revocados con antigüedad
  (por ejemplo > 30 días) o hacerlo en un job de mantenimiento.
- **Índices.** Los índices nuevos cubren filtros de clasificación/riesgo y
  búsqueda de hilos. Evitar añadir índices sin `EXPLAIN` que los respalde; los
  prefijos de 191 caracteres son necesarios por el límite de clave de InnoDB
  en `VARCHAR(998)`.
- **Códigos/estado.** Los `CHECK` del esquema validan estados principales;
  conviene mantener la validación Zod como primera línea y no depender solo
  de la aplicación.
- **Backups y producción.** El respaldo actual es un dump lógico local. Para
  producción: binlogs habilitados para PITR, copia fuera del host, cifrado en
  reposo, alerta por fallo de respaldo, prueba periódica de restauración y
  política de retención definida con el negocio.
- **Versionado del esquema.** Cualquier cambio de índices/columnas se genera
  con `npm run db:generate`, se revisa el SQL y se aplica con
  `npm run db:migrate`; nunca editar tablas manualmente en entornos
  compartidos. Para la externalización del HTML, `db:migrate` detecta si la
  base tiene `email_messages.body_html`, aplica hasta `0002`, externaliza los
  HTML a `data/uploads`, y solo entonces aplica `0003` (contract). Se probó en
  una instancia temporal con una base legacy en `0001` y un correo con HTML:
  `exit 0`, archivo UTF-8 creado, `body_html_path` asignado, columna eliminada
  y 4 migraciones; la segunda ejecución fue idempotente y una base nueva quedó
  con 23 tablas y 4 migraciones. `npm run db:externalize-email-html` sigue
  disponible como ejecución manual idempotente. `npm run db:optimize-email-assets`
  tampoco cambia el esquema: dejó los 382 HTML en 9,4 MiB, normalizó los 2.094
  adjuntos a 723 blobs y en una segunda corrida no tuvo cambios; ver ADR-009.

## Criterios de verificación rápida

```sql
-- Debe devolver +00:00 y una fecha UTC coherente
SELECT @@session.time_zone AS tz, NOW() AS db_now, UTC_TIMESTAMP() AS db_utc;

-- Debe devolver utf8mb4_unicode_ci
SELECT @@collation_server;

-- Todos los objetos de la app deben ser InnoDB
SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'pqr' AND ENGINE <> 'InnoDB';
```
