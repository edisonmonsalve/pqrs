# Diseño del sistema — Plataforma PQR Discol

- **Estado:** base V0 implementada; módulos de negocio en diseño
- **Última actualización:** 2026-12-14

Este documento describe la arquitectura objetivo y separa con claridad lo que ya existe de lo que está planificado. La ERS es la fuente de requisitos; este documento explica cómo se implementan.

## 1. Principios

1. **Monolito modular antes que microservicios.** Un solo despliegue de API, módulos con límites explícitos y transacciones locales.
2. **El dominio no depende de frameworks.** `@pqr/shared` contiene estados, roles, permisos y contratos puros. El servidor y el cliente dependen de él, nunca al revés.
3. **La base de datos no es el modelo de dominio.** Los repositorios traducen filas; los servicios trabajan con tipos de negocio.
4. **Toda acción relevante deja rastro.** Eventos del caso, auditoría y outbox se escribirán en la misma transacción que el cambio. En V0, la auditoría de usuarios y accesos se escribe después de la mutación; la transacción compartida forma parte de V1.
5. **Lo que la ERS no define no se inventa en silencio.** Los plazos, alertas y fórmulas pendientes se modelan como configuración versionada y quedan marcados como decisiones abiertas.

## 2. Contexto (C4 nivel 1)

```mermaid
flowchart LR
  aux[Auxiliar] --> web[Plataforma PQR]
  coord[Coordinador] --> web
  admin[Administrador] --> web
  auditor[Auditor] --> web
  web -->|IMAP| mail[Acuacar / Surtigas]
  web -->|SMTP| mail
  web -->|PDF / Excel| files[Informes]
```

## 3. Contenedores (C4 nivel 2)

```mermaid
flowchart TB
  subgraph Navegador
    spa[SPA React + Ant Design]
  end

  subgraph Servidor
    api[API Express + TypeScript]
    worker[Worker de ingesta y outbox<br/>planificado V1/V2]
  end

  db[(MariaDB 11.4)]
  storage[(Archivos .eml y adjuntos<br/>volumen local / S3)]
  imap[[Buzones IMAP]]
  smtp[[SMTP saliente]]

  spa -->|HTTPS /api/v1| api
  api --> db
  worker --> db
  worker --> imap
  worker --> smtp
  worker --> storage
  api --> storage
```

**Implementado en V0:** SPA, API, MariaDB, health checks, autenticación, usuarios, auditoría de acciones administrativas.
**Planificado:** worker de ingesta, envío SMTP, almacenamiento de adjuntos, informes.

## 4. Módulos del servidor

| Módulo    | Responsabilidad                                                        | Estado V0                                                                                                            |
| --------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `auth`    | Login, refresco rotativo, cierre de sesión, autenticación de acceso    | Implementado                                                                                                         |
| `users`   | Alta, edición, activación, roles y protección del último administrador | Implementado                                                                                                         |
| `audit`   | Escritura de eventos de seguridad y administración                     | Implementado (inserción)                                                                                             |
| `health`  | Liveness y readiness con verificación de base                          | Implementado                                                                                                         |
| `ingest`  | IMAP, `.eml`, deduplicación, asociación a hilos y cuarentena           | Diseñado, no implementado                                                                                            |
| `terms`   | Clientes, tipos, plazos versionados, festivos y radicados              | Implementado (RF-12): API `/terms` y pantalla Administración → Catálogos; valores oficiales pendientes de validación |
| `cases`   | Bandeja, detalle, asignación, transiciones, notas y reapertura         | Esquema creado, lógica pendiente                                                                                     |
| `mail`    | Plantillas, borradores, aprobación, envío y reintentos                 | Esquema creado, lógica pendiente                                                                                     |
| `reports` | Tablero, informe mensual y exportaciones                               | Pendiente de fórmulas                                                                                                |

### Reglas de dependencia

```text
modules/*/controller  →  modules/*/service  →  modules/*/repository  →  infra/db
                              ↓
                       modules/audit (interfaz)
infra/http, infra/security, infra/db  →  configuración e infraestructura
shared  →  sin dependencias externas de runtime
```

- Un controlador no consulta la base directamente.
- Un servicio no conoce Express ni Drizzle.
- Un módulo no importa el repositorio de otro módulo; usa el servicio o una interfaz explícita.
- `container.ts` es el único lugar que construye implementaciones concretas.

## 5. Flujo de una petición autenticada

```mermaid
sequenceDiagram
  participant C as Cliente
  participant A as API
  participant Auth as AuthService
  participant DB as MariaDB

  C->>A: Authorization: Bearer <access>
  A->>Auth: authenticate(token)
  Auth->>Auth: verificar firma, emisor, audiencia y expiración
  Auth->>DB: cargar usuario y token_version
  alt usuario activo y versión coincide
    A->>A: requirePermission(permiso)
    A->>DB: operación del módulo
    A->>DB: auditoría / evento
    A-->>C: 200 { data }
  else inválido o versión obsoleta
    A-->>C: 401 AUTH_REQUIRED
  end
```

## 6. Flujo de sesión

```mermaid
sequenceDiagram
  participant C as Cliente
  participant A as API
  participant DB as MariaDB

  C->>A: POST /auth/login {email, password}
  A->>DB: buscar usuario + verificar Argon2id
  A->>DB: guardar hash del refresh (7 días)
  A-->>C: access token + cookie httpOnly
  Note over C: access token en memoria
  C->>A: POST /auth/refresh (cookie)
  A->>DB: validar hash, rotar token
  A-->>C: nuevo access token + nueva cookie
```

## 7. Ingesta y correo (planificado)

1. El worker bloquea el buzón y lee UIDs nuevos.
2. Guarda el `.eml` crudo y calcula huellas.
3. Deduplica por `(mailbox_id, message_id_hash)` y, como respaldo, por fingerprint.
4. Resuelve el hilo por `In-Reply-To`/`References`; si no existe, crea un caso provisional.
5. Extrae cliente y tipo solo si la confianza es suficiente; si no, lo deja "por clasificar".
6. En una transacción guarda mensaje, adjuntos, caso y evento.
7. La respuesta se redacta en la plataforma, se aprueba si aplica y se encola en outbox; el despachador la envía por SMTP y registra el `Message-ID`.

Los detalles y los casos límite están en [ADR-007](adr/0007-ingesta-correo.md).

## 8. Despliegue

| Entorno    | Web           | API                 | Base                                        | Correo              |
| ---------- | ------------- | ------------------- | ------------------------------------------- | ------------------- |
| Local      | Vite 5173     | tsx watch 3000      | MariaDB en Docker 3306                      | Mailpit (pendiente) |
| CI         | Build de Vite | Typecheck y pruebas | Servicio MariaDB 11.4                       | No aplica           |
| Producción | Nginx + SPA   | Node 24             | MariaDB gestionada o contenedor con volumen | SMTP/IMAP reales    |

- La API aplica migraciones al arrancar en Docker Compose; en producción se recomienda un paso de despliegue separado y reversible.
- El contenedor de API corre como usuario `node`, no como root.
- Nginx sirve el SPA, aplica cabeceras de seguridad y hace proxy de `/api` y `/health`.
- El worker de ingesta se desplegará como proceso independiente usando la misma imagen y otra orden de arranque.

## 9. Seguridad

- Helmet, CORS con lista explícita, rate limiting global y de login.
- Validación de entrada con Zod en el borde y restricciones `CHECK` en la base.
- Contraseñas Argon2id; refresh token opaco y hasheado; access token corto.
- Registro de accesos y cambios con IP, agente y `requestId`; secretos y tokens redactados en logs.
- Consultas parametrizadas por Drizzle; no se concatena SQL con entrada de usuario.
- Pendiente: CSP de la API para respuestas HTML (no aplica al SPA), MFA, recuperación de contraseña, revocación de familia de refresh tokens y permisos de base de datos separados para auditoría.

## 10. Observabilidad y operación

- Logs estructurados con Pino, `requestId` propagado y nivel configurable.
- `/health/live` no toca dependencias; `/health/ready` verifica `SELECT 1`.
- Apagado ordenado con cierre del servidor HTTP y del pool.
- Pendiente: métricas Prometheus, trazas, alertas operativas, respaldos verificados y RPO/RTO acordados.

## 11. Pruebas

| Nivel              | Herramienta       | Cobertura actual                                    |
| ------------------ | ----------------- | --------------------------------------------------- |
| Dominio compartido | Vitest            | Roles, permisos y transiciones de estado            |
| Servicios          | Vitest con dobles | Login, refresco, logout, alta y edición de usuarios |
| API                | Pendiente         | Rutas HTTP y cookies                                |
| Integración        | Pendiente         | MariaDB real en CI                                  |
| E2E                | Pendiente         | Flujo de login, bandeja y respuesta                 |

## 12. Capacidad y rendimiento

La ERS menciona del orden de 10.000 casos. El esquema incluye índices por estado, responsable, cliente, tipo, fecha límite, meta interna y fecha de recepción. La bandeja deberá paginar en servidor y ordenar por urgencia; no se cargará la tabla completa en el navegador. Los umbrales concretos de latencia y volumen de correo siguen abiertos (IMP-06).

## 13. Decisiones abiertas que afectan la arquitectura

- Fórmula exacta de plazos, festivos, meta interna y redondeo del 70 % (REV-01, REV-02).
- Reglas de cierre, aprobación y reapertura (REV-03).
- Identidad de envío, cabeceras y límites de adjuntos (REV-06).
- Matriz de permisos definitiva (REV-07).
- Retención y acceso a datos personales (IMP-02).
- Fórmulas de los indicadores del tablero (IMP-04).
- Hospedaje, respaldos y operación (punto 9 de la revisión).
