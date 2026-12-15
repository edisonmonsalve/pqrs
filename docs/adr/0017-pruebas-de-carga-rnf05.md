# ADR-017 — Prueba de carga RNF-05: bandeja < 2 s con 10.000 casos

- **Estado:** verificado en el entorno local (MariaDB 13.1, equipo de desarrollo)
- **Fecha:** 2026-12-15

## Contexto

RNF-05 exige que un correo se refleje como caso en 5 minutos o menos y que la bandeja cargue en menos de 2 segundos con 10.000 casos (valores a validar). Hasta hoy no había ninguna medición: la base local tenía ~415 casos, insuficiente para detectar problemas de paginación, filtros o del resumen agregado del tablero (que recorre todos los casos abiertos sin paginar).

## Decisión / método

`npm run db:load-test -w @pqr/server [-- --count=N] [--keep] [--base-url=...]` (`server/src/infra/db/load-test.ts`):

1. Limpia siembras previas (`subject LIKE '[LOADTEST]%'`) y siembra N casos sintéticos deterministas (semilla fija) directamente en BD: distribución de estados, 25 % por clasificar, plazos calculados, eventos `CREATED`, notas en ~30 % y respuestas `SENT` en respondedores/cerrados. La siembra toma ~2,2 s para 10.000.
2. Con la API ya levantada (`npm run dev`), mide cada endpoint con login real: 3 de calentamiento + 30 corridas secuenciales, reportando p50/p95/máx y `PASS` si el HTTP es 200 y p95 < 2000 ms. Sale con código 1 si algo falla.
3. Limpia lo sembrado al terminar (por cascada FK) incluso si un endpoint falla; `--keep` lo conserva para inspección.

Endpoints medidos: bandeja página 1, página profunda (offset ~500), filtro `risk=OVERDUE`, `classificationStatus=PENDING`, búsqueda por texto, detalle de caso, y `GET /reports/summary` a 30 y 365 días (365 = sin parámetros, el caso pesado del tablero).

La segunda mitad de RNF-05 (correo → caso ≤ 5 min) la cubre el diseño: disparo manual inmediato o worker con `IMAP_POLL_INTERVAL_SECONDS` por defecto 120 s (máx. configurable 86400); el tiempo de proceso por lote está acotado por `IMAP_MAX_MESSAGES_PER_RUN`.

## Resultados (2026-12-15, 10.000 casos + 415 reales)

| Endpoint                 | p50    | p95    | máx    |
| ------------------------ | ------ | ------ | ------ |
| Bandeja página 1         | 30 ms  | 53 ms  | 77 ms  |
| Bandeja página profunda  | 77 ms  | 100 ms | 101 ms |
| Bandeja riesgo OVERDUE   | 25 ms  | 44 ms  | 83 ms  |
| Bandeja por clasificar   | 15 ms  | 18 ms  | 21 ms  |
| Bandeja búsqueda         | 27 ms  | 36 ms  | 36 ms  |
| Detalle de caso          | 7 ms   | 11 ms  | 12 ms  |
| Tablero summary 30 días  | 113 ms | 185 ms | 211 ms |
| Tablero summary 365 días | 121 ms | 155 ms | 196 ms |

Todos `PASS` con un orden de magnitud de margen frente a los 2000 ms. La base quedó intacta tras la limpieza (415 casos, 0 residuales `LOADTEST`).

## Alternativas descartadas

- **k6/JMeter externo:** exigiría instalar herramientas y escenarios HTTP concurrentes; el riesgo de RNF-05 es de latencia por volumen de datos (SQL/paginación/agregación), no de concurrencia de usuarios PQR. Si en el futuro hay muchos auxiliares simultáneos, se agregará concurrencia al mismo script.
- **Sembrar por la API pública:** 10.000 POSTs introducirían ruido de red/validación y tardarían minutos; la siembra directa por BD aísla el rendimiento de lectura, que es lo que pide RNF-05.
- **Optimizar preventivamente el resumen:** mide primero; con p95 ≤ 185 ms no se justifica reescribir agregaciones a SQL.

## Consecuencias y límites

- RNF-05 queda verificado para el entorno local de desarrollo (MariaDB 13.1 en Windows, API en el mismo equipo). La cifra de producción debe volver a medirse en el servidor destino (MariaDB 11.4 en Docker) con `db:load-test` antes de la firma.
- Umbral de revisión: si el volumen real se acerca a 100.000 casos, repetir la prueba; los sospechosos serían `/reports/summary` (recorre abiertos) y la búsqueda `LIKE '%…%'` sin índice de texto completo.
- La prueba es destructiva solo sobre filas `[LOADTEST]`: no debe correrse contra bases con datos que no se puedan sembrar/limpiar sin revisión (en producción, coordinar ventana).
