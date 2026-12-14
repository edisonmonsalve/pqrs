# ADR-001 — Monolito modular en un monorepo npm

- **Estado:** aceptado
- **Fecha:** 2026-12-14

## Contexto

La ERS propone una organización con `apps/api`, `apps/web` y `packages/shared` en un mismo repositorio, pero no impone una herramienta de monorepo. El equipo eligió una estructura con `server/` y `client/` y el uso de npm, ya disponible en el entorno, sin añadir pnpm ni Nx.

La escala esperada (equipo pequeño, decenas de miles de casos, un solo dominio) no justifica microservicios ni despliegues independientes. La lógica de plazos, radicación e ingesta comparte invariantes que se beneficiarían de transacciones locales en una sola base de datos.

## Decisión

- Un solo repositorio con npm workspaces: `shared/`, `server/` y `client/`.
- `@pqr/shared` contiene contratos y reglas puras: roles, permisos, estados, esquemas Zod y tipos de API. No depende de Express, React ni de la base de datos.
- `server/` es un monolito modular: cada módulo (`auth`, `users`, `ingest`, `terms`, `cases`, `mail`, `audit`, `reports`) encapsula controlador, servicio, repositorio y tipos. Los módulos se comunican por interfaces, no por acceso directo a tablas ajenas.
- `client/` consume la API HTTP; nunca importa código del servidor.
- Dirección de dependencias: `client` y `server` → `shared`; `shared` no depende de nadie.

## Consecuencias

- Un solo `npm install`, un solo pipeline y una sola versión de los contratos.
- Los cambios de contrato rompen la compilación de ambos lados, lo que es deseable.
- El despliegue sigue siendo independiente por contenedor (API y web), aunque el repositorio sea uno.
- Si en el futuro se necesita un worker de ingesta, se podrá ejecutar el mismo código como proceso separado sin partir el dominio.
- La estructura `server/`/`client/` se aparta de la propuesta literal de la ERS (`apps/`), decisión explícita del equipo; se documenta para evitar confusiones.
