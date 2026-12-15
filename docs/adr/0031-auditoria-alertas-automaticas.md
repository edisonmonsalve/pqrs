# ADR-031 — Las evaluaciones automáticas de alertas vacías no llenan la auditoría

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Desde ADR-025 las alertas se evalúan tras **cada** corrida de ingesta (cada 120 s con el worker). Cada evaluación escribía un `ALERTS_GENERATED` en `audit_events`, incluso sin crear ninguna alerta: el mismo ruido que ADR-021 corrigió para `EMAIL_INGEST_RUN`, ahora en el visor de auditoría como filas consecutivas del sistema. En la base local ya había 46 eventos de ese tipo.

## Decisión

1. **Sin evento cuando no pasa nada:** `generateAlerts` solo audita si creó al menos una alerta **o** si quien la ejecuta es un usuario (manual). La evaluación del sistema sin creaciones no escribe fila, igual que las corridas programadas vacías de ingesta (ADR-021). La evaluación en sí no cambia: sigue recorriendo abiertos y deduplicando por caso+umbral en cada corrida.
2. **Filtro combinado en el visor:** `GET /audit-events` acepta `excludeActions` (lista separada por comas, además del `excludeAction` singular existente). La pantalla de Auditoría trae la casilla «Incluir corridas automáticas (ingesta y alertas del sistema)» apagada por defecto, excluyendo `EMAIL_INGEST_RUN,ALERTS_GENERATED`.

## Alternativas descartadas

- **Evaluar alertas menos seguido (p. ej. cada hora):** retrasaría la detección de vencimientos; el costo de evaluar es bajo y el problema era el registro, no el cálculo.
- **Tabla separada para telemetría del worker:** fragmenta la trazabilidad; la política «sin efecto → sin evento» es consistente en todo el sistema.
- **Borrar los `ALERTS_GENERATED` históricos:** inmutables por RNF-07; quedan visibles solo si se marca la casilla.

## Consecuencias

- El registro vuelve a mostrar decisiones y efectos (alertas creadas, envíos, clasificaciones), no el latido del worker.
- `ALERTS_GENERATED` del sistema sigue apareciendo cuando sí crea alertas, con actor nulo y su contexto de corrida.

## Verificación (2026-12-15)

- Prueba: evaluación del sistema que crea la primera alerta audita; la segunda (0 creadas) no agrega eventos; la manual vacía sí audita.
- En vivo: total 377 eventos; con `excludeActions=EMAIL_INGEST_RUN,ALERTS_GENERATED` quedan 141; hay 46 `ALERTS_GENERATED` históricos.
- Suite completa en verde (129 server).
