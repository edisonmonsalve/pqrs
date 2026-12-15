# ADR-010 — Catálogos, plazos SLA y festivos administrables (RF-12)

- **Estado:** implementado (valores oficiales pendientes de validación)
- **Fecha:** 2026-12-15

## Contexto

RF-12 exige administrar desde la interfaz —sin cambios de código— los clientes, los tipos de PQR, los plazos por cliente/tipo (RN-01) y el calendario de festivos (RN-03). Solo existían el alta de clientes/tipos bajo `/cases` y listados de referencia de solo activos; no había edición, activación/desactivación, CRUD de reglas SLA ni de festivos. Tampoco existía el permiso `admin:sla`, necesario para separar la administración de plazos de la de catálogos.

Las decisiones de negocio siguen abiertas: la tabla oficial de plazos por cliente/tipo, el calendario de festivos de Colombia, si la meta interna se resta en días hábiles o calendario (RN-02) y la hora de corte/zona horaria del conteo. Este ADR no las cierra; registra cómo la plataforma las parametriza mientras se validan.

## Decisión

1. **Módulo `terms` bajo `/api/v1/terms`.** Nuevo módulo server (`term.controller/service/repository/types`) con contratos Zod en `shared/src/catalogs.ts` y pantalla única **Administración → Catálogos** (`/admin/catalogos`) con pestañas Clientes, Tipos de PQR, Plazos SLA y Festivos, visibles según permisos. Los listados administrativos incluyen inactivos; las referencias para radicar casos (`GET /cases/clients`, `GET /cases/pqr-types`) siguen devolviendo solo activos.
2. **Permisos granulares.** `admin:clients` (clientes), `admin:types` (tipos), `admin:sla` (reglas) y `admin:holidays` (festivos). El Administrador los tiene todos. Para los formularios de reglas, quien administra plazos puede **leer** clientes y tipos (`admin:sla` como permiso de lectura adicional) sin poder editarlos. Las altas históricas `POST /cases/clients` y `POST /cases/pqr-types` se conservan por compatibilidad y se documentan como secundarias frente a `/terms`.
3. **Reglas de integridad en el servicio.** Códigos únicos normalizados en mayúsculas; `internalGoalDays < businessDays`; vigencia coherente (`validTo >= validFrom`); las reglas **activas** de una misma combinación cliente/tipo no pueden superponerse en vigencia (`409`), de modo que reemplazar una regla exige acotar la vigencia o desactivar la anterior. La unicidad `(clientId, pqrTypeId, validFrom)` permanece en MariaDB como segunda barrera. Toda escritura audita antes/después.
4. **Festivos editables e importables.** Alta/edición por fecha (`AAAA-MM-DD`), eliminación e importación por lote de un año (1–100; crea y actualiza por fecha, sin borrar los demás). No se precarga ningún calendario: la tabla parte vacía hasta que Discol/Jurídico valide el calendario oficial.
5. **Alcance temporal de los cambios.** Clientes, plazos y festivos afectan solo a casos nuevos (radicación/clasificación). Los casos existentes conservan su `deadline_at`/`internal_goal_at` calculados; no hay recálculo retroactivo.

## Semilla y cálculo de plazos (provisional)

- La semilla mantiene 2 clientes (`ACU`, `SUR`), 5 tipos (`PET/QUE/REC/SUG/DEN`) y 10 reglas 15/2 desde `2026-01-01` como valores de referencia, no oficiales.
- `deadline_at = received_at + business_days` días hábiles e `internal_goal_at = deadline_at − internal_goal_days` días hábiles (RN-02/RF-10), excluyendo sábados, domingos y festivos registrados. Queda pendiente confirmar si los días de la meta interna son hábiles o calendario.

## Alternativas descartadas

- **Editar los plazos directamente en `settings`:** mezcla parámetros globales con reglas por cliente/tipo y vigencia; la tabla `sla_rules` ya modela la versión por fecha.
- **Permitir vigencias superpuestas y resolver por «la más reciente»:** crea ambigüedad al auditar qué regla aplicó a un caso; se prefiere fallar con `409` y obligar a acotar/desactivar.
- **Precargar un calendario de festivos colombiano «de referencia»:** un festivo incorrecto altera plazos legales; ante la decisión abierta se deja la tabla vacía y se documenta en pantalla.
- **Recalcular plazos de casos existentes al cambiar una regla:** reescribiría compromisos ya comunicados; el cambio aplica solo a casos nuevos.

## Consecuencias

- RF-12 queda funcional de punta a punta (API + UI + auditoría + pruebas) sin tocar el esquema: reutiliza `clients`, `pqr_types`, `sla_rules` y `holidays` tal como estaban modelados.
- El riesgo operativo se concentra en datos: nadie cargó aún el calendario oficial ni la tabla oficial de plazos; hasta hacerlo, los vencimientos usan la semilla provisional 15/2 y solo fines de semana.
- Un usuario con `admin:sla` pero sin `admin:clients`/`admin:types` ve la pestaña de plazos con los selectores poblados (solo lectura de catálogos), sin poder modificarlos.

## Verificación (2026-12-15)

- `npm run lint`, `format:check`, `typecheck`, `build` y `npm test` en verde (24 shared + 64 server).
- API en vivo: login administrador; `GET /terms/clients` (ACU, SUR), `GET /terms/pqr-types` (5 tipos), `GET /terms/sla-rules` (10 reglas 15/2) y `GET /terms/holidays?year=2026` (0) devuelven 200; sin sesión, `401`; ciclo completo de festivo temporal (crear → renombrar → listar → eliminar) verificado y limpio; UUID inválido devuelve `400 VALIDATION_ERROR`.
