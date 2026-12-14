# ADR-002 — MariaDB 11.4 LTS como base de datos

- **Estado:** aceptado por el equipo
- **Fecha:** 2026-12-14

## Contexto

La ERS permite MariaDB o PostgreSQL. El equipo eligió MariaDB, probablemente por familiaridad operativa y por el entorno de hospedaje previsto. La revisión técnica había recomendado PostgreSQL por índices parciales, restricciones más ricas y `RETURNING`, pero esa recomendación no era un requisito y queda descartada.

## Decisión

- MariaDB 11.4 LTS, codificación `utf8mb4` y collation `utf8mb4_unicode_ci`.
- Driver `mysql2` con pool y Drizzle ORM en modo `mysql`.
- Fechas y horas almacenadas en `DATETIME(3)` en UTC. La zona `America/Bogota` se aplica en presentación y en el cálculo de días hábiles, nunca en la base.
- Identificadores `CHAR(36)` con UUID generado en la aplicación.
- Migraciones SQL versionadas y revisadas, generadas con drizzle-kit y aplicadas por un comando explícito.

## Consecuencias

- Se renuncia a índices parciales y a `RETURNING`; las consultas se escriben para MariaDB y se prueban contra el contenedor `mariadb:11.4`.
- Las restricciones `CHECK` de MariaDB se aplican y complementan la validación de Zod, pero no sustituyen la lógica de negocio.
- La búsqueda insensible a mayúsculas depende de la collation; las columnas de correo se normalizan a minúsculas en la aplicación.
- La inmutabilidad de auditoría no puede apoyarse en permisos por fila del motor; se resuelve con permisos de base de datos y diseño de aplicación (ver ADR-006).
- **Riesgo abierto:** al momento de crear esta base, Docker no estaba instalado en el equipo de desarrollo, por lo que la migración no se ha ejecutado contra una instancia real. El pipeline de CI sí levanta MariaDB 11.4 y aplica migraciones.
