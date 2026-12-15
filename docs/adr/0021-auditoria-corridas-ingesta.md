# ADR-021 — Corridas vacías del worker no llenan la auditoría

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Con el worker programado habilitado (`IMAP_POLL_INTERVAL_SECONDS=120` por defecto), cada corrida escribía un evento `EMAIL_INGEST_RUN` en `audit_events`, incluso sin mensajes nuevos: ~720 filas/día de ruido que inundaban el visor de auditoría (ADR-020) y oscurecían las acciones reales de usuarios y sistema. En la base local ya había 100 eventos de ingesta acumulados por disparos manuales históricos.

## Decisión

1. **No auditar corridas programadas vacías:** si la corrida es del actor de sistema (`origin: SCHEDULED`) y `scanned = 0`, no se escribe `EMAIL_INGEST_RUN`. El disparo **manual** sí se audita siempre, aunque escanee 0 (alguien pidió sincronizar y queda evidencia). Toda corrida con mensajes (aunque sean duplicados) se audita en ambos orígenes.
2. **Filtro en el visor:** `GET /audit-events` acepta `excludeAction`; la pantalla de Auditoría trae por defecto excluido `EMAIL_INGEST_RUN` con una casilla «Incluir corridas de ingesta» para volver a verlas. Los 100 eventos históricos no se borran (inmutabilidad): solo se dejan de producir vacíos y se pueden ocultar.

## Alternativas descartadas

- **Auditar todo y filtrar solo en la UI:** la tabla seguiría creciendo ~720 filas/día para siempre; el filtro sin dejar de escribir no resuelve el origen.
- **Borrar/retener eventos viejos:** choca con RNF-07 (inmutabilidad desde la aplicación); la retención, si se define, será operativa y documentada, no silenciosa.
- **Aumentar el intervalo de polling:** sacrifica frescura (RNF-05 ≤ 5 min) para resolver un problema de auditoría.

## Consecuencias

- Con el worker activo, `audit_events` solo crece cuando pasa algo: correos nuevos, acciones de usuarios o parámetros.
- Una corrida programada vacía sigue siendo observable en el log de la API (`Corrida de ingesta IMAP completada` del worker) pero no en el visor; es una decisión consciente de señal/ruido.
- El filtro `excludeAction` queda genérico para futuras acciones ruidosas reutilizables desde la UI.

## Verificación (2026-12-15)

- Pruebas: corrida del sistema con 0 mensajes → sin evento; corrida manual con 0 mensajes → evento `EMAIL_INGEST_RUN` con `origin: MANUAL`; corrida del sistema con mensajes mantiene su auditoría (ya cubierta en ADR-012).
- En vivo: `excludeAction=EMAIL_INGEST_RUN` devuelve 115 eventos y `action=EMAIL_INGEST_RUN` 100; la suma coincide con el total (215).
