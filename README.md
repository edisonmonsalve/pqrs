# Plataforma PQR — Discol SAS

![Plataforma PQR - Discol SAS](docs/screenshots/login.png)

Base de la plataforma para radicar, clasificar, asignar y responder PQR de Acuacar y Surtigas, con plazos en días hábiles, trazabilidad y control por roles.

El proyecto se construye a partir de la ERS y de los diseños visuales de `docs/`. La revisión de requisitos, hallazgos y decisiones pendientes está en [`docs/revision-ers-y-disenos.md`](docs/revision-ers-y-disenos.md).

## Estado actual

**V0 — Fundaciones + V1 inicial (casos y bandeja).** La base técnica está montada y verificada con typecheck, lint, pruebas y build. Existe radicación manual de casos, bandeja con filtros y riesgo de vencimiento, asignación, máquina de estados, notas, respuesta por SMTP con hilo (borrador→envío), clasificación de pendientes y generación deduplicada de alertas, con plazos **provisionales** parametrizables (15 días hábiles, meta interna de 2), administración en pantalla de clientes, tipos de PQR, plazos SLA y festivos (RF-12) y plantillas de respuesta por tipo con variables (RF-19), tablero e informes de cumplimiento (V3).

## Capturas

> Referencia visual de la interfaz. Datos sensibles censurados (correos, nombres, documentos, teléfonos/direcciones y datos personales).

| Bandeja de casos                                                                                   | Detalle del caso e hilo de correo                                                        |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ![Bandeja de casos con indicadores de correo nuevo en el hilo](docs/screenshots/bandeja-casos.png) | ![Detalle del caso con hilo de correo y visor](docs/screenshots/detalle-correo-hilo.png) |

| Área                                                     | Estado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo npm (`shared`, `server`, `client`)              | Funcional                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| API Express 5 + TypeScript, logs, errores, health checks | Funcional                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| MariaDB 11.4: 22 tablas, migración inicial y semilla     | Migración generada; pendiente de ejecutar en un MariaDB real de este equipo                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Autenticación JWT corto + refresh rotativo en cookie     | Funcional y probado con dobles                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| RBAC y permisos compartidos                              | Funcional; matriz pendiente de validar con Discol                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Gestión de usuarios (RF-30/RF-31)                        | Funcional en API y pantalla React                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Catálogos, plazos SLA y festivos (RF-12)                 | Funcional en API (`/terms`) y en Administración → Catálogos; los valores oficiales (plazos por cliente/tipo y calendario de festivos) siguen pendientes de validación con Discol/Jurídico                                                                                                                                                                                                                                                                                                                              |
| Plantillas de respuesta (RF-19)                          | Funcional en API (`/templates`, borradores con `templateId`) y en Administración → Catálogos → Plantillas + selector en el detalle del caso; variables: radicado, nombre, correo, cliente, tipo, asunto, fecha y fecha límite. Textos corporativos v1 sembrados (acuse + una por tipo, ADR-027) para revisión de Discol/Jurídico                                                                                                                                                                                       |
| Login y layout protegido                                 | Funcional                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Bandeja y detalle de casos                               | Funcional con datos reales (radicación, asignación, transiciones, notas, respuesta SMTP, clasificación, riesgo y alertas); filtros avanzados persistidos en la URL, KPI tiles clicables y badge de pendientes en la navegación                                                                                                                                                                                                                                                                                         |
| Tablero e informes (RF-27 a RF-29)                       | Funcionales con datos reales: KPIs de cumplimiento/riesgo/vencidos/tiempo medio, serie diaria, cortes por estado/cliente/tipo/responsable, informe mensual corporativo descargable en **XLSX** e imprimible a PDF, y exportación CSV. Definiciones provisionales (formato oficial aún por definir)                                                                                                                                                                                                                     |
| Ingesta IMAP y adjuntos                                  | Disparo manual `POST /cases/ingest-email` y worker programado opt-in (`IMAP_WORKER_ENABLED`, `IMAP_POLL_INTERVAL_SECONDS`) por lotes (`IMAP_MAX_MESSAGES_PER_RUN`, 100 por defecto), cursor UID, deduplicación por Message-ID y huella; metadatos en MariaDB y crudos `.eml`, HTML y adjuntos en `data/uploads` (el visor descarga el HTML bajo demanda)                                                                                                                                                               |
| Campos etiquetados del correo (RF-03)                    | Extractor del formato Acuacar (póliza, documento, nombre, correo, dirección, teléfono, descripción) al ingerir y por backfill (`db:extract-mail-fields`); se guardan en `cases.mail_fields_json` con faltantes calculados y se muestran en el detalle. El formato de Surtigas sigue pendiente de análisis                                                                                                                                                                                                              |
| Clasificación automática (RF-07)                         | Al ingerir, si hay señales explícitas y sin ambigüedad de cliente (dominio/formulario/marca) y tipo (palabra del proceso), el caso nace clasificado con radicado y plazos (`classificationOrigin: AUTO`); si falta algo, queda pendiente con la sugerencia precargada en el detalle (`classificationSuggestion`). **Parámetros editables desde Administración → Catálogos → Clasificación automática** (umbrales, pesos, marcas/dominios y léxico por tipo, con vista previa asistida; permiso `admin:classification`) |
| Docker Compose, Dockerfiles y CI                         | Configurados; Docker no estaba instalado en el equipo de desarrollo                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

> **Decisiones abiertas:** plazos exactos, festivos, fórmula de alertas, cierre/reapertura, identidad de correo, matriz de permisos y fórmulas de informes. Están listadas en la revisión y no se presentan como resueltas. La base V0 no depende de ellas, pero V1 sí.

## Stack

- Node.js 24, npm 11 y TypeScript 5.9.
- **API:** Express 5, Zod 4, Drizzle ORM 0.45, mysql2, Pino, Argon2id, jose.
- **Web:** React 19, Vite 8, Ant Design 6, TanStack Query 5, React Router 7.
- **Base:** MariaDB 11.4 LTS (decisión del equipo; PostgreSQL fue solo una recomendación de la revisión).
- **Pruebas:** Vitest.
- **Infraestructura:** Docker Compose, Nginx, GitHub Actions y Dependabot.

## Estructura

```text
.
├── shared/                 # Contratos y reglas puras (@pqr/shared)
│   └── src/
│       ├── auth.ts         # Login y usuario autenticado
│       ├── cases.ts        # Estados y transiciones
│       ├── roles.ts        # Roles, permisos y matriz RBAC
│       ├── users.ts        # Schemas de usuarios
│       └── api.ts          # Envelopes y códigos de error
├── server/                 # API Express (@pqr/server)
│   ├── drizzle/            # Migraciones SQL versionadas
│   └── src/
│       ├── config/         # Validación de entorno
│       ├── infra/          # Base, seguridad, HTTP y logs
│       ├── modules/        # auth, users, audit, health
│       ├── app.ts          # Composición de Express
│       ├── container.ts    # Inyección de dependencias
│       └── main.ts         # Arranque y apagado ordenado
├── client/                 # SPA React (@pqr/client)
│   └── src/
│       ├── app/            # Tema, router, sesión y rutas protegidas
│       ├── features/       # Componentes por dominio
│       ├── layouts/        # Layout autenticado
│       ├── pages/          # Login, usuarios, casos, tablero, informes
│       └── shared/         # Cliente HTTP y utilidades
├── docs/
│   ├── adr/                # Decisiones de arquitectura
│   └── architecture/       # Diseño, modelo de datos y convenciones de API
├── docker-compose.yml
└── .env.example
```

## Requisitos

- Node.js `>=24 <27` y npm `>=11`.
- Docker con Compose para el camino reproducible, o una instalación local de MariaDB 11.4.
- En Windows, Git Bash o PowerShell; los comandos de ejemplo usan PowerShell cuando aplica.

## Arranque local

1. Copia el entorno y genera un secreto real:

   ```powershell
   Copy-Item .env.example .env
   # Edita .env y cambia JWT_SECRET, MARIADB_PASSWORD y SEED_ADMIN_PASSWORD
   ```

   Puedes generar el secreto con `openssl rand -base64 48` o con
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`.

2. Instala las dependencias del monorepo:

   ```powershell
   npm install
   ```

   npm 11 puede pedir aprobación para scripts de instalación. El `package.json` raíz ya incluye `allowScripts` para `argon2` y `esbuild`; si tu versión de npm lo solicita, ejecuta `npm install-scripts approve argon2 esbuild`.

3. Levanta MariaDB:

   ```powershell
   docker compose up -d db
   ```

   Si no tienes Docker, instala MariaDB 11.4+ y crea la base `pqr` y el usuario de `.env`. En Windows, los scripts locales usan un `datadir` persistente en `data\mariadb` (ignorado por Git, fuera de `tmp`):

   ```powershell
   # Configura data\mariadb\my.ini con datadir y puerto 3306 antes de arrancar
   powershell -ExecutionPolicy Bypass -File .\scripts\start-mariadb.ps1
   powershell -ExecutionPolicy Bypass -File .\scripts\stop-mariadb.ps1
   ```

   Para que arranque con Windows como servicio, ejecuta `.\scripts\register-mariadb-service.ps1` desde una consola de administrador. El respaldo comprimido con rotación se hace con `powershell -ExecutionPolicy Bypass -File .\scripts\backup-mariadb.ps1`.

   El diagnóstico y las prácticas operativas de la base están en el [runbook DBA](docs/operations/database-runbook.md). Los archivos de correo (`.eml`, HTML y adjuntos) se guardan en `data\uploads`, fuera de `tmp`, y se pueden reubicar con `UPLOAD_DIR`; el respaldo lógico de MariaDB no incluye esos archivos, así que deben respaldarse junto con la base.

4. Aplica el esquema y crea el administrador inicial:

   ```powershell
   npm run db:migrate
   npm run db:seed
   ```

5. Arranca API y web en modo desarrollo:

   ```powershell
   npm run dev
   ```

   - Web: <http://localhost:5173>
   - API: <http://localhost:3000>
   - Salud: <http://localhost:3000/health/ready>

6. Inicia sesión con `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD`. La pantalla **Administración → Usuarios** permite crear cuentas y cambiar rol o estado.

### Todo con Docker

```powershell
Copy-Item .env.example .env
# Ajusta JWT_SECRET y contraseñas
docker compose up --build
```

- Web y proxy: <http://localhost:8080>
- API: <http://localhost:3000>
- La API aplica migraciones al arrancar.
- Para crear el administrador inicial: `docker compose exec api node dist/infra/db/seed.js`.

El contenedor de la base conserva los datos en el volumen `db_data` y la API los archivos de correo (`.eml`, HTML y adjuntos) en el volumen `uploads_data` (`/app/uploads`).

## Scripts

| Comando                             | Qué hace                                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                       | Levanta shared en watch, API y web                                                                                          |
| `npm run build`                     | Compila shared, API y SPA                                                                                                   |
| `npm run typecheck`                 | Verifica tipos en los tres paquetes                                                                                         |
| `npm run lint` / `lint:fix`         | ESLint                                                                                                                      |
| `npm run format` / `format:check`   | Prettier                                                                                                                    |
| `npm test`                          | Pruebas de shared y server                                                                                                  |
| `npm run db:generate`               | Genera una migración desde el esquema                                                                                       |
| `npm run db:migrate`                | Aplica migraciones                                                                                                          |
| `npm run db:externalize-email-html` | Mueve el HTML histórico de correos a archivos (migración única entre 0002 y 0003)                                           |
| `npm run db:optimize-email-assets`  | Optimiza HTML histórico (`data:image` → adjuntos) y normaliza adjuntos a blobs por SHA-256; idempotente                     |
| `npm run db:extract-mail-fields`    | Extrae campos etiquetados (RF-03) de correos históricos a `cases.mail_fields_json`; idempotente                             |
| `npm run db:auto-classify-pending`  | Clasifica pendientes históricos con sugerencia completa (RF-07); dry-run por defecto, `--apply` en workspace server escribe |
| `npm run db:import-history`         | Importa la hoja histórica CSV como casos `MIGRATED` (RF-32); dry-run por defecto, `--apply` en workspace server escribe     |
| `npm run db:load-test`              | Prueba de carga RNF-05 (10.000 casos sintéticos, p95 por endpoint, autolimpieza); requiere la API corriendo                 |
| `npm run db:seed`                   | Crea administrador inicial y configuración base                                                                             |
| `npm run db:studio`                 | Abre Drizzle Studio                                                                                                         |

## API

La convención completa está en [`docs/architecture/api-conventions.md`](docs/architecture/api-conventions.md). Resumen:

- Base `/api/v1`; salud en `/health`.
- Sesión: `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`.
- Usuarios: `GET /users`, `POST /users`, `PATCH /users/:id` con permiso `admin:users`.
- Catálogos y plazos (RF-12): `GET/POST/PATCH /terms/clients`, `GET/POST/PATCH /terms/pqr-types`, `GET/POST/PATCH /terms/sla-rules` y `GET/POST/PATCH/DELETE /terms/holidays` (más `POST /terms/holidays/import`), con permisos `admin:clients`, `admin:types`, `admin:sla` y `admin:holidays`; pantalla **Administración → Catálogos**. Los listados administrativos incluyen inactivos; las referencias de casos (`GET /cases/clients`, `GET /cases/pqr-types`) siguen devolviendo solo activos.
- Plantillas de respuesta (RF-19): `GET/POST/PATCH /templates` con permiso `admin:templates`; `GET /cases/:id/response-templates` lista las activas que aplican al caso. Al crear un borrador con `templateId`, el servidor rellena asunto y cuerpo desde la plantilla con los datos del caso; si el usuario edita el texto en la interfaz, el borrador se guarda como respuesta libre.
- Casos: `GET /cases`, `POST /cases` (radicación manual con radicado), `GET /cases/:id`, `POST /cases/:id/assign`, `POST /cases/:id/transition`, `POST /cases/:id/notes`, `POST /cases/:id/responses` (borrador) y `POST /cases/:id/responses/:responseId/send` (envío SMTP con hilo), `POST /cases/:id/classify`, `POST /cases/alerts/run`, `POST /cases/ingest-email` (manual; el worker programado opt-in `IMAP_WORKER_ENABLED=true` sincroniza el buzón cada `IMAP_POLL_INTERVAL_SECONDS` con actor de sistema, `origin: SCHEDULED` en auditoría); referencias en `GET /cases/clients` y `GET /cases/pqr-types`.
- Envío SMTP: requiere `SMTP_HOST` y `SMTP_FROM` (ver `.env.example`); sin configurar responde `409`, y un fallo de entrega deja la respuesta `FAILED` con motivo y responde `502 MAIL_DELIVERY_FAILED`.
- Hilo entrante: al ingerir, las respuestas cuyo `In-Reply-To`/`References` coincide con un caso existente se adjuntan a ese caso (`EMAIL_RECEIVED`) en vez de crear uno nuevo; el detalle muestra los correos del hilo. `GET /cases/:id` expone `hasHtml` y el cuerpo HTML se obtiene bajo demanda en `GET /cases/:id/emails/:emailId/html`; el `.eml` original y los adjuntos se descargan desde sus rutas autenticadas.
- Reglas provisionales de casos: plazo 15 días hábiles y meta interna de 2 (desde `sla_rules`/`settings`); la meta interna se calcula como la fecha límite legal menos N días hábiles (RN-02/RF-10), pendiente confirmar con Discol/Jurídico si esos N días son hábiles o calendario; riesgo = `AT_RISK` al 70 % de la meta interna, `GOAL_BREACHED` al pasar la meta y `OVERDUE` al pasar el plazo; pasar a `RESPONDIDA` exige una respuesta **enviada**; las alertas se deduplican por caso y umbral (70/100/OVERDUE).
- Access token de 15 minutos en memoria; refresh opaco en cookie `httpOnly` con rotación.
- Errores con `code`, `message`, `requestId` y `details` opcional.

## Decisiones de arquitectura

| ADR                                                                 | Decisión                                                                           |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [ADR-001](docs/adr/0001-monolito-modular-monorepo.md)               | Monolito modular en monorepo npm                                                   |
| [ADR-002](docs/adr/0002-mariadb.md)                                 | MariaDB 11.4 LTS                                                                   |
| [ADR-003](docs/adr/0003-drizzle-migraciones.md)                     | Drizzle ORM y migraciones SQL                                                      |
| [ADR-004](docs/adr/0004-autenticacion-jwt.md)                       | JWT corto y refresh rotativo                                                       |
| [ADR-005](docs/adr/0005-rbac.md)                                    | RBAC con permisos compartidos                                                      |
| [ADR-006](docs/adr/0006-auditoria-outbox.md)                        | Auditoría de solo inserción y outbox                                               |
| [ADR-007](docs/adr/0007-ingesta-correo.md)                          | Ingesta IMAP idempotente (propuesta)                                               |
| [ADR-008](docs/adr/0008-frontend-antd-tokens.md)                    | React + Ant Design con tokens de los diseños                                       |
| [ADR-009](docs/adr/0009-html-imagenes-correo.md)                    | HTML e imágenes de correo en blobs                                                 |
| [ADR-010](docs/adr/0010-catalogos-plazos-festivos.md)               | Catálogos, plazos SLA y festivos (RF-12)                                           |
| [ADR-011](docs/adr/0011-plantillas-respuesta.md)                    | Plantillas de respuesta con variables (RF-19)                                      |
| [ADR-012](docs/adr/0012-worker-ingesta-programada.md)               | Worker programado de ingesta IMAP                                                  |
| [ADR-013](docs/adr/0013-extractor-campos-etiquetados.md)            | Extractor de campos etiquetados (RF-03)                                            |
| [ADR-014](docs/adr/0014-clasificacion-automatica.md)                | Clasificación automática conservadora (RF-07)                                      |
| [ADR-015](docs/adr/0015-tablero-informes.md)                        | Tablero e informes de cumplimiento (RF-27 a RF-29)                                 |
| [ADR-016](docs/adr/0016-migracion-historico-hoja-calculo.md)        | Migración del histórico de la hoja de cálculo (RF-32)                              |
| [ADR-017](docs/adr/0017-pruebas-de-carga-rnf05.md)                  | Pruebas de carga RNF-05 (bandeja < 2 s con 10.000 casos)                           |
| [ADR-018](docs/adr/0018-respaldo-restauracion-rnf06.md)             | Respaldo diario completo y restauración probada (RNF-06)                           |
| [ADR-019](docs/adr/0019-parametros-clasificacion-ui.md)             | Parámetros de clasificación automática editables desde la interfaz                 |
| [ADR-020](docs/adr/0020-auditoria-global-adjuntos-salientes.md)     | Visor global de auditoría y adjuntos salientes desde el hilo                       |
| [ADR-021](docs/adr/0021-auditoria-corridas-ingesta.md)              | Corridas vacías del worker no llenan la auditoría                                  |
| [ADR-022](docs/adr/0022-filtros-avanzados-bandeja-url.md)           | Bandeja con filtros avanzados persistidos en la URL                                |
| [ADR-023](docs/adr/0023-glass-ordenamiento-ui.md)                   | Glass en navegación/selects, titulares Archivo y ordenamiento                      |
| [ADR-024](docs/adr/0024-adjuntos-salientes-subidos.md)              | Subida de archivos nuevos para adjuntar a respuestas y enlace directo por caso     |
| [ADR-025](docs/adr/0025-automatizacion-procesos.md)                 | Automatización: alertas tras ingesta, Respondida automática y asignación por carga |
| [ADR-026](docs/adr/0026-cierre-automatico-al-enviar.md)             | Cierre automático al enviar, asignación por defecto y reapertura al responder      |
| [ADR-027](docs/adr/0027-plantillas-oficiales-informe-xlsx-visor.md) | Textos oficiales v1, informe XLSX/PDF y visor de correo rediseñado                 |
| [ADR-028](docs/adr/0028-visor-correo-tipografia-pie-imagenes.md)    | Visor: tipografía de correo, pie corporativo separado e imágenes de adjuntos       |
| [ADR-029](docs/adr/0029-imagenes-html-visor.md)                     | Imágenes del HTML del correo visibles en el visor                                  |
| [ADR-030](docs/adr/0030-visor-html-defecto-pie-atenuado.md)         | Visor: HTML por defecto fiel al original, sin metadatos técnicos y pie atenuado    |
| [ADR-031](docs/adr/0031-auditoria-alertas-automaticas.md)           | Las evaluaciones automáticas de alertas vacías no llenan la auditoría              |
| [ADR-032](docs/adr/0032-no-leidos-tarjeta-marca-cliente.md)         | No leídos por usuario, tarjeta jerarquizada y marca por cliente (Acuacar/Surtigas) |
| [ADR-033](docs/adr/0033-logos-marca-cliente.md)                     | Logos oficiales de Acuacar y Surtigas en `client/public/brands`                    |
| [ADR-034](docs/adr/0034-ux-detalle-tabla-vacios.md)                 | Detalle con acciones fijas, vista de tabla en bandeja y vacíos ilustrados          |
| [ADR-035](docs/adr/0035-tarjeta-premium-superficies-glass.md)       | Tarjeta premium por marca y superficies glass en toda la interfaz                  |
| [ADR-036](docs/adr/0036-pulido-ui-accesibilidad.md)                 | Pase profesional UI/UX: foco visible, movimiento reducido y responsive             |
| [ADR-037](docs/adr/0037-case-card-marca-anillo-plazo.md)            | Case Card: columna de marca con logo oficial y anillo de plazo                     |
| [ADR-038](docs/adr/0038-hilo-correo-correo-nuevo-timeline.md)       | Hilo de correo: correo nuevo en la bandeja y línea de tiempo en el detalle         |

## Seguridad

- Contraseñas con Argon2id; nunca se registran en logs.
- Refresh token hasheado en base y rotado en cada uso.
- `token_version` invalida sesiones al cambiar rol o desactivar una cuenta.
- Helmet, CORS restringido, límite global y límite específico de login.
- Validación Zod y consultas parametrizadas.
- Pendiente antes de producción: MFA o recuperación de contraseña según decisión, permisos de base separados para auditoría, CSP definitiva, respaldos probados y revisión de retención de datos.

## Diseño visual

Los tokens de los PNG están aplicados en `client/src/app/theme.ts` y `client/src/styles/global.css`: fondo `#F6F7F9`, superficie blanca, borde `#E2E8F0`, texto `#0F172A`, secundario `#475569`, primario `#0B5CAD`, tipografía Inter, radios de 8–12 px y estados de éxito/advertencia/peligro con contraste AA. La interfaz está en español y las fechas se muestran en `America/Bogota`.

## Próximos pasos

1. Cerrar con Discol y jurídico las decisiones de la sección 9 de la revisión (plazos, festivos, alertas, cierre/reapertura) y cargar el calendario oficial de festivos —ya puede cargarse desde Administración → Catálogos → Festivos (sin cambios de código), pero el calendario oficial aún no está validado—.
2. Operar la ingesta IMAP con buzones reales de prueba: el worker programado ya está implementado y es opt-in (`IMAP_WORKER_ENABLED=true`); falta activarlo con un buzón de ensayo y cerrar límites y corpus anonimizado.
3. Probar el envío SMTP contra un servidor real (Mailpit/DreamHost de ensayo) y cargar los textos oficiales de plantillas de respuesta validados por Discol/Jurídico (el mecanismo RF-19 ya está implementado).
4. Llevar a producción los respaldos RNF-06 ya implementados y ensayados en local (`scripts\backup-pqr.ps1`/`restore-pqr.ps1`): copia fuera del host, cifrado, responsable/alerta por fallo, y repetir prueba de carga y restauración en el servidor destino (MariaDB 11.4/Docker).
5. Ejecutar `docker compose up --build` en un equipo con Docker y verificar la migración real.

## Documentación

- [Revisión de ERS y diseños](docs/revision-ers-y-disenos.md)
- [Capturas de la interfaz](#capturas)
- [Diseño del sistema](docs/architecture/system-design.md)
- [Modelo de datos](docs/architecture/data-model.md)
- [Convenciones de API](docs/architecture/api-conventions.md)
- [Runbook DBA de MariaDB](docs/operations/database-runbook.md)
- [Especificación de requisitos](<docs/Especificación%20de%20requisitos%20(ERS)%20Plataforma%20PQR%20—%20Discol%20SAS.md>)
