# ADR-006 — Auditoría de solo inserción y outbox transaccional

- **Estado:** aceptado; inmutabilidad física pendiente
- **Fecha:** 2026-12-14

## Contexto

RF-24, RF-25 y los requisitos de trazabilidad exigen saber quién hizo qué, cuándo, desde dónde y con qué valores antes y después. La revisión IMP-03 advirtió que una tabla que la misma aplicación puede actualizar o borrar no es realmente inmutable.

## Decisión

- Tres registros separados:
  - `case_events`: historia funcional del caso (asignación, transición, nota, respuesta, alerta), con actor, rol, antes/después y metadatos.
  - `audit_events`: acciones administrativas y de seguridad (login, usuarios, configuración).
  - `data_access_logs`: lecturas de datos personales cuando la política lo exija.
- Solo inserción desde la aplicación. No se exponen endpoints de edición o borrado.
- Los efectos externos (envío de correo, notificaciones) se encolan en `outbox_messages` dentro de la misma transacción que el cambio de estado. Un proceso posterior los entrega con reintentos e idempotencia, evitando correos enviados sin registro o registros sin correo.
- `case_events` reserva `hash` y `prev_hash` para una cadena de integridad verificable.

## Consecuencias

- La trazabilidad funcional y la auditoría de seguridad no se mezclan.
- La inmutabilidad **física** requiere una fase operativa: usuario de base de datos con solo `INSERT`/`SELECT` sobre las tablas de auditoría, sin `UPDATE`/`DELETE`, y respaldos separados. Mientras la API use el mismo usuario para todo, la inmutabilidad es organizacional, no técnica.
- La cadena de hash aún no se calcula; el esquema está preparado. Se implementará junto con un verificador y una prueba de manipulación.
- El outbox exige un despachador (worker) que todavía no existe en V0.
