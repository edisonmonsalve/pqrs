# Convenciones de API — Plataforma PQR Discol

- **Base:** `/api/v1`
- **Formato:** JSON UTF-8
- **Autenticación:** `Authorization: Bearer <accessToken>`
- **Fechas:** ISO 8601 en UTC (`2026-12-14T15:30:00.000Z`)
- **Idioma:** mensajes de error y textos de interfaz en español

## 1. Envoltorios

Recurso individual o acción:

```json
{
  "data": { "...": "..." }
}
```

Listado paginado:

```json
{
  "data": [],
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 42,
    "totalPages": 3
  }
}
```

Error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Los datos enviados no son válidos",
    "details": [],
    "requestId": "9f1c2d3e-..."
  }
}
```

`details` es opcional. `requestId` siempre está presente en errores y se devuelve también en la cabecera `X-Request-Id`. Si el cliente envía un `X-Request-Id` de hasta 100 caracteres, se respeta; si no, se genera un UUID.

## 2. Códigos de error

| Código                     | HTTP típico | Significado                                                         |
| -------------------------- | ----------- | ------------------------------------------------------------------- |
| `AUTH_REQUIRED`            | 401         | Falta token, es inválido, expiró o la sesión fue invalidada         |
| `AUTH_INVALID_CREDENTIALS` | 401         | Correo o contraseña incorrectos                                     |
| `AUTH_TOKEN_EXPIRED`       | 401         | Reservado para distinguir expiración; hoy se usa `AUTH_REQUIRED`    |
| `AUTH_FORBIDDEN`           | 403         | Usuario autenticado sin permiso u origen no permitido               |
| `VALIDATION_ERROR`         | 400         | Cuerpo, consulta o parámetro inválido; JSON mal formado             |
| `NOT_FOUND`                | 404         | Recurso inexistente o ruta desconocida                              |
| `CONFLICT`                 | 409         | Regla de negocio o unicidad                                         |
| `RATE_LIMITED`             | 429         | Límite de solicitudes excedido                                      |
| `MAIL_DELIVERY_FAILED`     | 502         | El servidor SMTP rechazó o no entregó la respuesta (queda `FAILED`) |
| `INTERNAL_ERROR`           | 500         | Error no controlado                                                 |

Las rutas de un módulo no implementado devuelven `NOT_FOUND` hasta que existan.

## 3. Autenticación y sesión

- `POST /api/v1/auth/login` recibe `{ "email": string, "password": string }`. Devuelve `accessToken` y `user` con `permissions`. Establece la cookie `pqr_refresh` (`httpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` según entorno).
- `POST /api/v1/auth/refresh` no recibe cuerpo; usa la cookie y rota el refresh token. Responde con el mismo formato que login. Si el token fue revocado, expirado o reutilizado responde `401 AUTH_REQUIRED` y el cliente debe volver al login.
- `POST /api/v1/auth/logout` revoca el refresh si existe, limpia la cookie y responde `204`.
- `GET /api/v1/auth/me` devuelve el usuario autenticado y sus permisos.
- El access token vive 15 minutos por defecto y se mantiene en memoria del cliente. No se acepta en cookies ni en query string.
- Login, refresco y cierre de sesión rechazan un `Origin` no incluido en `CORS_ORIGIN` cuando la cabecera está presente.

## 4. Autorización

- Cada ruta protegida declara un permiso de `@pqr/shared`. El servidor verifica el permiso contra el usuario recargado de la base y su `token_version`.
- Cambiar el rol o desactivar a un usuario incrementa `token_version` e invalida sus access tokens vigentes.
- Los errores de autorización no revelan si el recurso existe.

## 5. Paginación, orden y búsqueda

- Parámetros: `page` (entero ≥ 1, por defecto 1), `pageSize` (entero 1–100, por defecto 20) y `search` (texto, máximo 160 caracteres).
- Los listados de casos usarán orden por urgencia y permitirán `sort` explícito; los listados administrativos usan el orden más reciente primero.
- `totalPages` es al menos 1, incluso con `total = 0`.
- La búsqueda escapa `%`, `_` y `\` antes de aplicar `LIKE`.

## 6. Validación

- Esquemas Zod viven en `@pqr/shared` cuando son contrato entre cliente y servidor.
- Los parámetros de ruta UUID se validan antes de consultar la base.
- Los cuerpos tienen límite de 1 MB; los adjuntos se manejarán por una ruta específica en V2.
- Los mensajes de validación son comprensibles para el usuario final; los detalles técnicos de Zod se envían en `details`.

## 7. Endpoints implementados (V0 y casos V1 inicial)

| Método | Ruta                                           | Permiso                       | Descripción                                                                                                                                                                                                                                                                                                       |
| ------ | ---------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health/live`                                 | —                             | Proceso vivo (sin base de datos)                                                                                                                                                                                                                                                                                  |
| GET    | `/health/ready`                                | —                             | Proceso listo; verifica MariaDB                                                                                                                                                                                                                                                                                   |
| GET    | `/api/v1`                                      | —                             | Identificación de la API                                                                                                                                                                                                                                                                                          |
| POST   | `/api/v1/auth/login`                           | —                             | Inicio de sesión                                                                                                                                                                                                                                                                                                  |
| POST   | `/api/v1/auth/refresh`                         | cookie                        | Rotación de sesión                                                                                                                                                                                                                                                                                                |
| POST   | `/api/v1/auth/logout`                          | cookie                        | Cierre de sesión                                                                                                                                                                                                                                                                                                  |
| GET    | `/api/v1/auth/me`                              | sesión                        | Usuario y permisos                                                                                                                                                                                                                                                                                                |
| GET    | `/api/v1/users`                                | `admin:users`                 | Listado paginado y búsqueda, con orden `sortBy=name                                                                                                                                                                                                                                                               | createdAt | lastLoginAt`+`order=asc | desc` |
| POST   | `/api/v1/users`                                | `admin:users`                 | Alta de usuario                                                                                                                                                                                                                                                                                                   |
| PATCH  | `/api/v1/users/:id`                            | `admin:users`                 | Edición de nombre, rol o estado                                                                                                                                                                                                                                                                                   |
| GET    | `/api/v1/templates`                            | `admin:templates`             | Plantillas de respuesta administradas, incluidas inactivas (RF-19)                                                                                                                                                                                                                                                |
| POST   | `/api/v1/templates`                            | `admin:templates`             | Alta de plantilla con alcance opcional (`clientId`/`pqrTypeId` nulos = todos); variables `{{radicado}}`, `{{nombre}}`, `{{correo}}`, `{{cliente}}`, `{{tipo}}`, `{{asunto}}`, `{{fecha}}`, `{{fechaLimite}}`, `{{poliza}}`, `{{documento}}`, `{{telefono}}`, `{{direccion}}`; variable desconocida devuelve `400` |
| PATCH  | `/api/v1/templates/:id`                        | `admin:templates`             | Edición de textos, alcance o activación (enviar `clientId: null` quita el alcance de cliente)                                                                                                                                                                                                                     |
| GET    | `/api/v1/reports/summary?from=&to=`            | `reports:read`                | Resumen agregado del tablero/informes (RF-27): totales del período (recibidos, cumplimiento provisional, tiempo medio), foto actual (vencidos/riesgo/pendientes), cortes por estado/cliente/tipo/responsable, alertas por umbral y serie diaria. Fechas AAAA-MM-DD hora Bogotá, máx. 366 días                     |
| GET    | `/api/v1/reports/monthly.xlsx?from=&to=`       | `reports:read`                | Informe mensual corporativo en XLSX (hojas Resumen, Por cliente, Por tipo, Por estado y Serie diaria) desde el mismo resumen (ADR-027)                                                                                                                                                                            |
| GET    | `/api/v1/cases/:id/response-templates`         | `cases:read`                  | Plantillas **activas** que aplican al cliente/tipo del caso, de la más específica a la más general (RF-19)                                                                                                                                                                                                        |
| GET    | `/api/v1/terms/clients`                        | `admin:clients` o `admin:sla` | Clientes administrados, incluidos inactivos (RF-12)                                                                                                                                                                                                                                                               |
| POST   | `/api/v1/terms/clients`                        | `admin:clients`               | Alta de cliente; código único normalizado en mayúsculas                                                                                                                                                                                                                                                           |
| PATCH  | `/api/v1/terms/clients/:id`                    | `admin:clients`               | Edición y activación/desactivación de cliente                                                                                                                                                                                                                                                                     |
| GET    | `/api/v1/terms/pqr-types`                      | `admin:types` o `admin:sla`   | Tipos de PQR administrados, incluidos inactivos (RF-12)                                                                                                                                                                                                                                                           |
| POST   | `/api/v1/terms/pqr-types`                      | `admin:types`                 | Alta de tipo de PQR; código único normalizado en mayúsculas                                                                                                                                                                                                                                                       |
| PATCH  | `/api/v1/terms/pqr-types/:id`                  | `admin:types`                 | Edición y activación/desactivación de tipo de PQR                                                                                                                                                                                                                                                                 |
| GET    | `/api/v1/terms/sla-rules`                      | `admin:sla`                   | Reglas de plazo por cliente/tipo, con vigencia y estado                                                                                                                                                                                                                                                           |
| POST   | `/api/v1/terms/sla-rules`                      | `admin:sla`                   | Alta de regla (`businessDays`, `internalGoalDays`, `validFrom`, `validTo?`); la meta interna debe ser menor que el plazo y las vigencias activas no pueden superponerse (`409`)                                                                                                                                   |
| PATCH  | `/api/v1/terms/sla-rules/:id`                  | `admin:sla`                   | Edición de plazos, vigencia o estado (sin cambiar cliente/tipo); mismas validaciones de meta y superposición                                                                                                                                                                                                      |
| GET    | `/api/v1/terms/holidays?year=`                 | `admin:holidays`              | Festivos del año indicado (o todos si se omite `year`), ordenados por fecha                                                                                                                                                                                                                                       |
| POST   | `/api/v1/terms/holidays`                       | `admin:holidays`              | Alta de festivo por fecha `AAAA-MM-DD`; duplicado devuelve `409`                                                                                                                                                                                                                                                  |
| POST   | `/api/v1/terms/holidays/import`                | `admin:holidays`              | Importación por lote de un año (1–100 festivos): crea los nuevos y actualiza el nombre de los existentes; responde `{ year, created, updated, total }`                                                                                                                                                            |
| PATCH  | `/api/v1/terms/holidays/:date`                 | `admin:holidays`              | Renombra el festivo de esa fecha (`:date` en formato `AAAA-MM-DD`)                                                                                                                                                                                                                                                |
| DELETE | `/api/v1/terms/holidays/:date`                 | `admin:holidays`              | Elimina el festivo de esa fecha (`204`); el cambio aplica a cálculos de casos nuevos                                                                                                                                                                                                                              |
| GET    | `/api/v1/cases`                                | `cases:read`                  | Bandeja paginada por vencimiento (filtros `status`, `clientId`, `pqrTypeId`, `assigneeId`, `classificationStatus`, `risk`, `origin`, `from`/`to` por recepción, `unassigned`, `search`; orden `sort` (recent/deadline/oldest, defecto recent)); cada caso incluye `risk` provisional                              |
| POST   | `/api/v1/cases`                                | `cases:create`                | Radicación manual; genera radicado y calcula plazo/meta interna                                                                                                                                                                                                                                                   |
| GET    | `/api/v1/cases/:id`                            | `cases:read`                  | Detalle con eventos, notas, historial de asignación, respuestas y correos del hilo (metadatos y `hasHtml`, sin el HTML pesado); incluye `mailFields` (campos etiquetados RF-03 del correo origen, con `missingFields`) o `null` sin extracción                                                                    |
| GET    | `/api/v1/cases/:id/emails/:emailId/html`       | `cases:read`                  | Cuerpo HTML del correo leído desde el almacenamiento de archivos; el visor lo solicita solo al abrir la pestaña HTML                                                                                                                                                                                              |
| POST   | `/api/v1/cases/:id/assign`                     | `cases:assign`                | Asigna responsable único; `RADICADA → ASIGNADA`                                                                                                                                                                                                                                                                   |
| POST   | `/api/v1/cases/:id/transition`                 | `cases:transition`            | Transición de estado según la máquina de estados; reapertura exige `cases:reopen` **y motivo** (`note`, mín. 3 caracteres)                                                                                                                                                                                        |
| GET    | `/api/v1/cases/classification-params`          | `admin:classification`        | Parámetros vigentes de clasificación automática (RF-07) o los defectos si aún no se guardaron (ADR-019)                                                                                                                                                                                                           |
| PUT    | `/api/v1/cases/classification-params`          | `admin:classification`        | Guarda parámetros completos (umbrales, pesos, marcas/dominios, léxico); valida códigos contra el catálogo y audita antes/después                                                                                                                                                                                  |
| POST   | `/api/v1/cases/classification-params/preview`  | `admin:classification`        | Vista previa asistida: sugiere cliente/tipo para una muestra con los parámetros enviados, sin guardarlos                                                                                                                                                                                                          |
| GET    | `/api/v1/cases/assignable-users`               | `cases:assign`                | Usuarios activos asignables                                                                                                                                                                                                                                                                                       |
| GET    | `/api/v1/cases/clients`                        | `cases:read`                  | Clientes activos (referencia)                                                                                                                                                                                                                                                                                     |
| POST   | `/api/v1/cases/clients`                        | `admin:clients`               | Alta de cliente (compatibilidad; preferir `POST /api/v1/terms/clients`)                                                                                                                                                                                                                                           |
| GET    | `/api/v1/cases/pqr-types`                      | `cases:read`                  | Tipos de PQR activos (referencia)                                                                                                                                                                                                                                                                                 |
| POST   | `/api/v1/cases/pqr-types`                      | `admin:types`                 | Alta de tipo de PQR (compatibilidad; preferir `POST /api/v1/terms/pqr-types`)                                                                                                                                                                                                                                     |
| POST   | `/api/v1/cases/:id/notes`                      | `cases:note`                  | Agrega nota interna (caso no cerrado)                                                                                                                                                                                                                                                                             |
| POST   | `/api/v1/cases/:id/responses`                  | `cases:reply`                 | Crea borrador de respuesta (`DRAFT`); con `templateId` el servidor genera asunto/cuerpo desde la plantilla (RF-19) y registra la plantilla en auditoría; plantilla inactiva o de otro alcance devuelve `409`. `attachments` reutiliza archivos del hilo del caso (ADR-020) o subidos nuevos como blobs (ADR-024)  |
| POST   | `/api/v1/cases/:id/response-attachments`       | `cases:reply`                 | Sube un archivo nuevo (multipart campo `file`, máx. 10 MB) para adjuntar a una respuesta; se guarda como blob por SHA-256 y devuelve su referencia                                                                                                                                                                |
| GET    | `/api/v1/audit-events`                         | `audit:read`                  | Visor global de auditoría paginado (filtros `action`, `excludeAction`, `entityType`, `actorUserId`, `from`, `to`) con actor, antes/después y metadatos de solicitud (RF-24 a RF-26). Las corridas programadas de ingesta sin mensajes no se auditan (ADR-021)                                                     |
| POST   | `/api/v1/cases/:id/responses/:responseId/send` | `cases:reply`                 | Envía el borrador por SMTP en el hilo del caso; éxito `SENT` y paso automático del caso a `RESPONDIDA` (ADR-025), fallo `FAILED` + `502 MAIL_DELIVERY_FAILED`; `409` si SMTP no está configurado                                                                                                                  |
| POST   | `/api/v1/cases/:id/classify`                   | `cases:create`                | Clasificación manual de un caso `PENDING` (cliente/tipo, radicado y plazos). La automática (RF-07) ocurre en la ingesta con señales explícitas y actor de sistema (`classificationOrigin: AUTO`); el detalle siempre expone `classificationSuggestion` para precargar los selectores                              |
| POST   | `/api/v1/cases/alerts/run`                     | `cases:assign`                | Genera alertas deduplicadas (70/100/OVERDUE) y notificaciones al responsable. También se evalúan automáticamente tras cada corrida de ingesta (ADR-025)                                                                                                                                                           |
| POST   | `/api/v1/cases/ingest-email`                   | `cases:create`                | Disparo **manual** de ingesta IMAP (`IMAP_*`): crea casos `PENDING` o adjunta respuestas al hilo (`attached`); `409` si no está configurado. El worker programado (`IMAP_WORKER_ENABLED=true`) hace lo mismo por intervalo con actor de sistema                                                                   |

### Ejemplo de alta de usuario

```http
POST /api/v1/users
Authorization: Bearer <token>
Content-Type: application/json

{
  "email": "auxiliar@discol.com",
  "fullName": "Laura Gómez",
  "role": "AUXILIAR",
  "temporaryPassword": "una-clave-temporal-larga"
}
```

Respuesta `201`:

```json
{
  "data": {
    "id": "uuid",
    "email": "auxiliar@discol.com",
    "fullName": "Laura Gómez",
    "role": "AUXILIAR",
    "active": true,
    "lastLoginAt": null,
    "createdAt": "2026-12-14T15:30:00.000Z",
    "updatedAt": "2026-12-14T15:30:00.000Z"
  }
}
```

Reglas de edición aplicadas en el servicio:

- Un administrador no puede desactivarse ni quitarse su propio rol.
- No se puede dejar el sistema sin al menos un administrador activo.
- Un correo duplicado devuelve `409 CONFLICT`.

Reglas de catálogos, plazos y festivos (RF-12, módulo `/terms`):

- Cada escritura registra auditoría con antes/después (`CLIENT_CREATED/UPDATED`, `PQR_TYPE_CREATED/UPDATED`, `SLA_RULE_CREATED/UPDATED`, `HOLIDAY_CREATED/UPDATED/DELETED`, `HOLIDAYS_IMPORTED`).
- Códigos de cliente y de tipo de PQR únicos y normalizados en mayúsculas (`409` si ya existe otro registro con el mismo código). Desactivar un cliente o tipo conserva el historial y lo excluye de las referencias de casos nuevos.
- Una regla SLA exige `internalGoalDays < businessDays` y vigencia válida (`validTo >= validFrom` si se informa). Solo se impide la superposición entre reglas **activas** de la misma combinación cliente/tipo; para reemplazar una regla vigente hay que acotar su vigencia o desactivarla antes de activar la nueva. La unicidad `(clientId, pqrTypeId, validFrom)` sigue siendo de base de datos.
- Los cambios de catálogos, plazos y festivos aplican a casos **nuevos** (radicación/clasificación); no recalculan `deadline_at` ni `internal_goal_at` de casos existentes. Los valores oficiales de plazos y el calendario de festivos de Colombia siguen pendientes de validación con Discol/Jurídico (decisiones abiertas de la ERS).

Reglas de plantillas de respuesta (RF-19):

- Cada escritura administrativa registra auditoría con antes/después (`RESPONSE_TEMPLATE_CREATED/UPDATED`). No hay eliminación: una plantilla se retira del uso desactivándola (`active: false`), conservando el histórico de borradores creados desde ella.
- Solo se aceptan las variables soportadas (`radicado`, `nombre`, `correo`, `cliente`, `tipo`, `asunto`, `fecha`, `fechaLimite`); cualquier otra entre `{{ }}` se rechaza al guardar (`400`). La ERS menciona también «póliza», pero el caso no tiene ese dato: se agregará cuando exista fuente de datos.
- Al crear el borrador con `templateId`, el servidor valida que la plantilla exista, esté activa y que su alcance (cliente/tipo) coincida con el caso —en casos aún sin clasificar solo aplican plantillas generales— y rellena asunto y cuerpo con los datos del caso en el momento de la creación. El borrador guarda ya el texto resuelto; editar la plantilla después no altera borradores existentes.
- Los textos oficiales de las plantillas los define Discol/Jurídico; la tabla parte vacía (sin textos de ejemplo precargados).

## 8. Límites de tasa

- Global bajo `/api/v1`: 300 solicitudes cada 15 minutos por IP.
- Login: 10 intentos fallidos cada 15 minutos por IP; los inicios exitosos no consumen cuota.
- Las respuestas `429` usan el mismo envelope de error con `code: "RATE_LIMITED"`.
- En producción detrás de proxy, configurar `TRUST_PROXY=true` solo si el proxy es confiable.

## 9. Convenciones para módulos futuros

- Recursos: sustantivos en plural y minúsculas (`/cases`, `/clients`, `/holidays`, `/templates`).
- Acciones no CRUD como subrecurso: `POST /cases/:id/assign`, `/transition`, `/notes`, `/reopen`, `/responses`.
- Cabecera `If-Match` o campo `version` en el cuerpo para concurrencia optimista en casos.
- Cabecera `Idempotency-Key` obligatoria en envíos de respuesta y migraciones; se almacenará la clave y la respuesta asociada.
- Los filtros de listado usan query string con nombres estables (`status`, `clientId`, `pqrTypeId`, `assigneeId`, `from`, `to`).
- Las exportaciones devuelven un identificador de trabajo y se descargan por una ruta separada; no bloquean la petición HTTP.
- Los endpoints de auditoría son de solo lectura y nunca devuelven secretos ni cuerpos completos de correo si el rol no lo permite.

## 10. Versionado

- Cambios incompatibles crean `/api/v2`; los cambios aditivos se hacen dentro de `v1`.
- Un campo obsoleto se marca en documentación y se elimina tras una ventana de transición.
- Todavía no existe un contrato OpenAPI generado; se añadirá cuando se estabilicen los endpoints de casos.
