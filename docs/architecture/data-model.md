# Modelo de datos — Plataforma PQR Discol

- **Motor:** MariaDB 11.4 LTS, `utf8mb4`, `utf8mb4_unicode_ci`
- **Esquema:** `server/src/infra/db/schema.ts`
- **Migración inicial:** primera migración de `server/drizzle/` (`0000_*.sql`)

## 1. Convenciones

- Identificadores `CHAR(36)` con UUID generado en la aplicación. Las tablas de eventos usan `BIGINT UNSIGNED AUTO_INCREMENT`.
- Fechas y horas en `DATETIME(3)` en UTC. La zona `America/Bogota` se usa solo para presentación y cálculo de días hábiles.
- Booleanos como `BOOLEAN` (alias de `TINYINT(1)`).
- Borrado lógico mediante `active` en catálogos y usuarios. Los casos y su historia no se borran.
- `created_at` y `updated_at` con `CURRENT_TIMESTAMP(3)`; `updated_at` usa `ON UPDATE` nativo.
- Los JSON se usan para cargas variables (destinatarios, metadatos, antes/después), no para sustituir columnas consultables.
- Los `CHECK` refuerzan enums críticos; Zod sigue siendo la primera validación.

## 2. Grupos de tablas

### Identidad y acceso

| Tabla            | Propósito                                                   |
| ---------------- | ----------------------------------------------------------- |
| `users`          | Cuentas, rol, estado, hash de contraseña y `token_version`  |
| `refresh_tokens` | Hashes de refresh tokens, expiración, revocación y rotación |

### Catálogos y términos

| Tabla                | Propósito                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `clients`            | Acuacar, Surtigas y futuros clientes; formato de radicado                                                    |
| `pqr_types`          | Tipos de PQR configurables                                                                                   |
| `sla_rules`          | Plazo en días hábiles y meta interna por cliente/tipo; la unidad de la meta interna queda pendiente (REV-01) |
| `holidays`           | Festivos colombianos por fecha                                                                               |
| `radicado_sequences` | Secuencia anual por cliente, con bloqueo transaccional                                                       |
| `settings`           | Parámetros generales versionables                                                                            |

### Casos y comunicaciones

| Tabla                    | Propósito                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cases`                  | Caso, radicado, clasificación, estado, responsable, fechas y versión optimista                                                                                                      |
| `case_assignments`       | Historial de asignaciones y reasignaciones con motivo                                                                                                                               |
| `case_notes`             | Notas internas                                                                                                                                                                      |
| `case_responses`         | Borradores, aprobación, envío y fallos de respuesta                                                                                                                                 |
| `response_templates`     | Plantillas por cliente y tipo                                                                                                                                                       |
| `email_messages`         | Mensajes entrantes y salientes, hilo, texto y rutas a archivos de correo (HTML y `.eml`)                                                                                            |
| `cases.mail_fields_json` | Campos etiquetados extraídos del correo origen (RF-03, ADR-013): póliza, documento, nombre, correo, dirección, teléfono y descripción; los faltantes se calculan al leer el detalle |
| `attachments`            | Metadatos y ubicación de adjuntos; el binario vive fuera de la base                                                                                                                 |
| `mailboxes`              | Buzones IMAP, `UIDVALIDITY` y último UID procesado                                                                                                                                  |

### Control, auditoría y operación

| Tabla              | Propósito                                                             |
| ------------------ | --------------------------------------------------------------------- |
| `case_events`      | Historia funcional del caso con actor, antes/después y hash reservado |
| `audit_events`     | Acciones administrativas y de seguridad                               |
| `data_access_logs` | Lecturas de datos personales cuando la política lo exija              |
| `notifications`    | Notificaciones internas por usuario                                   |
| `alerts`           | Alertas de plazo con clave de deduplicación                           |
| `outbox_messages`  | Efectos externos pendientes (correo, notificaciones) con reintentos   |

## 3. Diagrama simplificado

```mermaid
erDiagram
  users ||--o{ refresh_tokens : tiene
  clients ||--o{ sla_rules : define
  pqr_types ||--o{ sla_rules : aplica
  clients ||--o{ cases : recibe
  pqr_types ||--o{ cases : clasifica
  users ||--o{ cases : responsable
  cases ||--o{ case_assignments : historial
  cases ||--o{ case_notes : notas
  cases ||--o{ case_responses : respuestas
  cases ||--o{ email_messages : hilo
  mailboxes ||--o{ email_messages : recibe
  email_messages ||--o{ attachments : adjunta
  cases ||--o{ case_events : eventos
  cases ||--o{ alerts : alertas
  users ||--o{ audit_events : actor
  users ||--o{ notifications : destinatario
```

## 4. Invariantes y restricciones

- `users.email` es único. La aplicación normaliza el correo a minúsculas.
- `refresh_tokens.token_hash` es único; nunca se guarda el token en claro.
- Un usuario no puede quedarse sin al menos un administrador activo (regla de servicio + conteo).
- `cases.radicado` es único cuando existe; `provisional_radicado` también. Un caso sin clasificar puede no tener radicado definitivo.
- `cases.version` implementa concurrencia optimista para evitar que dos usuarios sobrescriban el mismo caso.
- `sla_rules` es único por cliente, tipo y fecha de inicio de vigencia. La vigencia se resuelve por fecha del hecho, no por fecha actual.
- `email_messages` es único por buzón y hash de `Message-ID`. Se guarda también el `Message-ID` original para trazabilidad.
- `email_messages.fingerprint` permite detectar duplicados cuando falta `Message-ID`.
- `alerts.dedupe_key` evita repetir la misma alerta para el mismo caso y umbral.
- `case_events`, `audit_events` y `data_access_logs` no tienen endpoints de actualización ni borrado.

## 5. Decisiones de modelado

### Radicado provisional

La ERS no define qué radicado asignar cuando no se identifica cliente o tipo (REV-04). El modelo separa `provisional_radicado` de `radicado`: al clasificar se asigna el definitivo y se conserva el provisional para auditoría. La secuencia definitiva vive en `radicado_sequences` y se reserva dentro de una transacción con `SELECT ... FOR UPDATE`.

### Plazo y meta interna

`cases.deadline_at` e `internal_goal_at` se calculan al radicar o clasificar usando `sla_rules`, `holidays` y la fecha de recepción (encabezado `Date`). Implementación provisional alineada con RN-02/RF-10: `deadline_at = received_at + business_days` días hábiles e `internal_goal_at = deadline_at - internal_goal_days` días hábiles (saltando sábados, domingos y festivos). Queda pendiente con Discol/Jurídico confirmar si los días de la meta interna son hábiles o calendario, la zona horaria/hora de corte y el redondeo del 70 %. Mientras una decisión no esté cerrada, las columnas admiten `NULL`. No se debe interpretar `NULL` como "sin plazo": significa "aún no calculable".

### Hilos de correo

`thread_root_message_id` conserva el valor original; `thread_root_hash` es el índice único/consultable, porque un `VARCHAR(998)` en `utf8mb4` excede el límite de clave de InnoDB. Lo mismo aplica a `message_id_hash`.

### Archivos de correo fuera de la base

MariaDB guarda los metadatos consultables, el hilo, `body_text` y las rutas relativas (`raw_path`, `body_html_path` y `attachments.storage_key`). El contenido pesado —crudo `.eml`, cuerpo HTML y adjuntos— vive en el almacenamiento de archivos (`data/uploads` en local, volumen `uploads_data` en Docker). Cada correo nuevo usa `<caseId>/<emailId>.eml` y `<caseId>/<emailId>.html`, de modo que una respuesta del hilo no sobrescribe el crudo original. Los adjuntos se guardan una sola vez como blobs direccionados por contenido en `blobs/<sha256[:2]>/<sha256>` (`ADR-009`); los históricos con clave `<caseId>/<uuid><ext>` se normalizan con `npm run db:optimize-email-assets`. La ingesta verifica duplicados por `message_id_hash` o por `fingerprint` y limpia los archivos escritos si la transacción falla, conservando blobs compartidos. El HTML guardado reemplaza imágenes `data:image` y `cid:` resueltos por `https://assets.pqr.invalid/<attachmentId>` (dominio reservado) en lugar de duplicar binarios; el cliente carga esos adjuntos del mismo correo de forma autenticada, los convierte en `object URLs` y muestra el HTML saneado con DOMPurify en un iframe con `sandbox`. El HTML se sirve bajo demanda mediante `GET /api/v1/cases/:id/emails/:emailId/html`.

### Auditabilidad

`case_events` incluye `before_json`, `after_json`, actor, rol, IP, agente y `request_id`. Los campos `hash` y `prev_hash` están reservados para una cadena de integridad; todavía no se calculan. La inmutabilidad física requiere permisos de base de datos separados (ADR-006).

### Outbox

Los efectos externos no se ejecutan dentro de la petición HTTP. Se inserta un registro `PENDING` en `outbox_messages` en la misma transacción del cambio de estado; un despachador lo toma, lo marca `PROCESSING` y luego `SENT` o `FAILED` con retroceso exponencial. Esto evita correos enviados sin registro y registros sin correo.

## 6. Índices principales

- Bandeja: `cases(status, deadline_at)`, `cases(assignee_id, status)`, `cases(received_at)`, `cases(deadline_at)`, `cases(internal_goal_at)`.
- Filtros: `cases(client_id)`, `cases(pqr_type_id)`, `cases(thread_root_hash)`.
- Correo: `email_messages(case_id, created_at)`, `email_messages(mailbox_id, fingerprint)`, único `(mailbox_id, message_id_hash)`.
- Auditoría: `case_events(case_id, occurred_at)`, `audit_events(entity_type, entity_id)`, `audit_events(actor_user_id, occurred_at)`.
- Outbox: `(status, available_at)` para tomar trabajos pendientes.

## 7. Pendientes del modelo

- Tabla de transiciones permitidas si la matriz deja de ser estática.
- Versionado formal de plantillas y su historial de cambios.
- Adjuntos de respuestas salientes (hoy `attachments` cuelga de `email_messages`).
- Retención y anonimización de datos personales.
- Relación explícita entre buzón y cliente si un buzón atiende varios clientes.
- Cadena de hash y verificación de auditoría.
