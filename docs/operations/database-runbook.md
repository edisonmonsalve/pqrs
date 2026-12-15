# Runbook DBA — MariaDB de la Plataforma PQR

Guía operativa y registro de diagnóstico de la base local. Aplica al entorno de
desarrollo Windows con MariaDB instalado en `C:\Program Files\MariaDB 13.1` y
datos persistentes en `data\mariadb` (ignorada por Git). En Docker, la imagen
objetivo del proyecto es `mariadb:11.4` LTS.

## Topología local

| Elemento           | Valor                                                          |
| ------------------ | -------------------------------------------------------------- |
| Servidor           | `mariadbd.exe` (puerto `3306`, escucha solo en `127.0.0.1`)    |
| Datadir            | `data\mariadb\`                                                |
| Base / usuario app | `pqr` / `pqr` (contraseña en `.env`, no en este documento)     |
| Cliente visual     | HeidiSQL (`127.0.0.1:3306`, usuario `pqr`, base `pqr`)         |
| Log de errores     | `data\mariadb.err.log`                                         |
| Slow query log     | `data\mariadb-slow.log` (umbral `0.5 s`)                       |
| Respaldos          | `data\backups\pqr_AAAAMMDD_HHMMSS.sql.gz`                      |
| Salud de la API    | `GET /health/live`, `GET /health/ready` (comprueba `SELECT 1`) |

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
| Sin respaldo automatizado                    | No existía carpeta ni script de respaldo.                                                                                                                                                                                                                                                              | `scripts\backup-mariadb.ps1`: `mariadb-dump` con `--single-transaction`, `--quick`, `--routines`, `--triggers`, `--events`, `--hex-blob`, salida comprimida gzip y rotación (7 por defecto). Verificado: archivo legible, 23 `CREATE TABLE`, ~172 MB comprimido en ~15 s con el estado actual.                                                                                                                                                                                                                                                       |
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

El 2026-12-15 se realizó un ensayo de restauración completo en una instancia
MariaDB temporal en el puerto `3307` (datadir temporal, sin tocar la base
local): el dump se cargó con `exit 0` en 6,1 s y devolvió los mismos conteos
que la base original (`cases=401`, `email_messages=400`, `attachments=2094`,
`users=1`, `case_events=403`, `settings=4`, `refresh_tokens=40`,
`__drizzle_migrations=2`), el timestamp corregido del caso de prueba y los
índices nuevos. La instancia temporal se detuvo y eliminó al finalizar. Antes
de producción debe repetirse con la política de respaldo y retención final,
incluido un responsable y una alerta por fallo.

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

- **Bloat de HTML en `email_messages` (prioridad alta).** La tabla ocupa
  ~247 MB para 400 correos; `body_html` suma ~246,8 M de caracteres, con 245
  correos que contienen imágenes `data:image` base64 (máximos de ~6,6 M
  caracteres por fila). Además hay 2.094 adjuntos registrados (~282 MB) y
  ~683 MB en archivos bajo `uploads`, con 2.010 adjuntos de tipo imagen: el
  HTML está duplicando imágenes ya almacenadas como adjuntos. Impacto: tabla
  caliente y respaldos de ~172 MB comprimidos. Mejora recomendada: al ingerir,
  conservar referencias `cid:` o externalizar imágenes a adjuntos/objeto y
  servir en el visor mediante URL autenticada, o guardar solo texto + HTML
  acotado; para los 400 registros actuales, diseñar una limpieza por lotes con
  prueba de aceptación del visor. No se modificaron datos del correo en esta
  pasada porque afecta la fidelidad del visor.
- **Búsqueda textual.** Los filtros de la bandeja usan `LIKE '%texto%'`, que no
  puede usar índices B-tree. Si el volumen crece, migrar a índice `FULLTEXT`
  en `cases(subject, sender_email, sender_name, radicado)` y adaptar la
  consulta; para `radicado` puede mantenerse búsqueda por prefijo.
- **Deduplicación por fingerprint.** Se detectó un par de filas con el mismo
  `mailbox_id` + `fingerprint` y `message_id` distinto (dos casos creados para
  el envío duplicado `[PQRS-EXT-2026-0292]`). `messageExists` valida solo
  `message_id_hash`; conviene consultar también `fingerprint` (y decidir si se
  agrega restricción única tras limpiar el duplicado). No se borraron datos.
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
  compartidos.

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
