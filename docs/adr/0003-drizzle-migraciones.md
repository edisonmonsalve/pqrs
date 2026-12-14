# ADR-003 — Drizzle ORM y migraciones SQL versionadas

- **Estado:** aceptado
- **Fecha:** 2026-12-14

## Contexto

Se necesita un acceso tipado a MariaDB sin ocultar el SQL ni atar el proyecto a un ORM con codegen pesado. La ERS exige TypeScript y el equipo valora migraciones revisables.

## Decisión

- Drizzle ORM sobre `mysql2` para consultas y transacciones.
- `drizzle-kit generate` produce migraciones SQL en `server/drizzle/`; se revisan y se confirman en el repositorio.
- `server/src/infra/db/migrate.ts` aplica las migraciones con el migrador de Drizzle.
- El esquema completo vive en `server/src/infra/db/schema.ts`. Los repositorios traducen filas a tipos de dominio; los servicios no conocen Drizzle.
- No se usa `drizzle-kit push` en entornos compartidos ni en producción.

## Consecuencias

- El SQL generado es auditable y reproducible.
- Cualquier cambio de esquema requiere una migración nueva; nunca se edita una migración ya aplicada.
- Las pruebas unitarias no dependen de la base; las de integración se añadirán contra MariaDB en CI.
- Drizzle no genera identificadores ni `updated_at` por sí solo: la base usa `CURRENT_TIMESTAMP(3)` y `ON UPDATE` para auditoría temporal, y la aplicación genera UUID.
