# ADR-022 — Bandeja con filtros avanzados persistidos en la URL y badge de pendientes

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

La bandeja es la pantalla principal de trabajo del auxiliar/coordinador. Tenía búsqueda, estado, cliente, riesgo, por clasificar y sin asignar (con KPI tiles clicables y chips), pero no permitía filtrar por tipo de PQR, responsable, origen o rango de fechas, y los filtros aplicados se perdían al recargar o al compartir la vista con un compañero, porque vivían solo en estado del componente (salvo la lectura inicial desde `?risk=`/`?classificationStatus=`).

## Decisión

1. **Filtros completos en la API de listado:** `listCasesQuerySchema` suma `origin` (`EMAIL|MANUAL|MIGRATED`) y rango de recepción `from`/`to` (fechas `AAAA-MM-DD` inclusivas, validadas `from <= to`); tipo y responsable ya existían en el contrato y solo faltaba exponerlos en la UI. El repositorio filtra por `origin` y por `receivedAt` en el SQL (índices `cases_received_idx` y velocidad verificada en la prueba de carga).
2. **URL como fuente persistente en la bandeja:** todos los filtros (búsqueda, estado, cliente, tipo, responsable, riesgo, origen, clasificación, sin asignar y rango) se inicializan desde la query string y se escriben de vuelta con `replace` en cada cambio. Recargar, compartir el enlace o volver con el botón atrás reproduce la misma vista; los enlaces profundos del tablero (`?risk=OVERDUE`, `?classificationStatus=PENDING`) siguen funcionando.
3. **Controles nuevos en la fila de filtros:** Tipo de PQR y Responsable (este último solo si el rol puede asignar, que es quien carga la lista de asignables), Origen y `DatePicker.RangePicker` de recepción. Cada filtro activo aparece como chip cerrable (también los nuevos, con nombre legible y rango de fechas), y «Limpiar todo» resetea también la URL.
4. **Badge de pendientes en la navegación:** el enlace «Bandeja» muestra el conteo de casos por clasificar (misma query que la bandeja, refresco cada 60 s, oculto si es 0), para que el trabajo pendiente sea visible desde cualquier pantalla sin polling agresivo.

## Alternativas descartadas

- **Tabla de casos en vez de tarjetas:** las tarjetas con avance de plazo son la identidad actual de la bandeja (diseño aprobado); el problema era encontrar/filtrar, no el formato. Una vista de tabla queda como mejora futura si operación la pide.
- **Guardar filtros en `localStorage`:** invisible al compartir y divergente entre dispositivos; la URL es el estado natural y auditable de una vista operativa.
- **Filtros solo en cliente sobre la página cargada:** con paginación en servidor daría totales incorrectos; por eso el rango y el origen se resolvieron en backend.

## Consecuencias

- Copiar/pegar la URL de la bandeja reproduce exactamente la vista (útil para «mira estos vencidos» entre auxiliar y coordinador).
- El badge comparte caché de React Query con el KPI «Por clasificar» de la bandeja: una sola petición por minuto en el layout.
- Nuevos filtros futuros deben sumarse en los tres lugares a la vez: esquema compartido, repositorio y sincronización de URL en `CasesPage` (queda señalado en el código).

## Verificación (2026-12-15)

- Pruebas de servicio: listado por origen, por responsable+tipo y por rango de recepción sobre el fake con filtros completos; esquema rechaza rangos invertidos.
- En vivo: `origin=MIGRATED` → 0 (aún no hay migrados en local), rango 2026 → 383 casos, rango invertido → `400 VALIDATION_ERROR`.
- Suite completa en verde (29 shared + 121 server) y prueba de carga previa sin regresión de índices (ADR-017).
