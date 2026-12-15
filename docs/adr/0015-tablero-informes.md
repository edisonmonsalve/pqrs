# ADR-015 — Tablero e informe mensual de cumplimiento (RF-27 a RF-29)

- **Estado:** implementado (definiciones provisionales; formato oficial pendiente)
- **Fecha:** 2026-12-15

## Contexto

RF-27 pide un tablero con cumplimiento, casos en riesgo, vencidos, tiempo medio y carga por auxiliar; RF-28, informe mensual de cumplimiento por cliente en PDF y Excel con formato configurable (sin formato exigido por ahora, decisión 9 de la ERS); RF-29, exportar listados filtrados a Excel. Las fórmulas de informes son una decisión abierta de negocio (sección 9 de la revisión): no hay definición oficial de «cumplimiento» ni del tiempo medio.

`DashboardPage` y `ReportsPage` eran placeholders. Ya existían las piezas: riesgo por caso (`computeCaseRisk`), alertas, respuestas enviadas con `sentAt` y el permiso `reports:read`.

## Decisión

1. **Un solo endpoint agregado:** `GET /api/v1/reports/summary?from=&to=` (`reports:read`), contratos en `shared/src/reports.ts`. El servidor calcula todo con consultas simples (casos del período, casos abiertos, envíos, alertas, festivos) y devuelve totales, cortes por estado/cliente/tipo/responsable, alertas por umbral y serie diaria recibido/enviado.
2. **Dos semánticas separadas y etiquetadas en la UI:**
   - _Período_ (fechas inclusivas en hora de Bogotá; por defecto últimos 30 días; máximo 366): casos recibidos, respuestas enviadas, alertas creadas y la serie diaria.
   - _Foto actual_ (sin filtro): abiertos, vencidos, meta interna vencida, en riesgo (70 %, con festivos), pendientes de clasificar y carga por responsable.
3. **Definiciones provisionales de cumplimiento:**
   - _Cumplimiento_ = envíos del período con `sentAt <= deadlineAt` sobre envíos del período con fecha límite conocida (porcentaje con un decimal; `null` si no hubo envíos medibles).
   - _Tiempo medio de respuesta_ = promedio recepción → **primer** envío por caso (en días, un decimal), para no castigar reenvíos ni premiar respuestas múltiples; `null` sin envíos.
   - «Clasificados del período» incluye casos con `classificationStatus = CLASSIFIED` o con plazo calculado (un caso clasificado y luego… no se desclasifica: ambas vías cubren el histórico radicado a mano).
     Cuando Discol defina la fórmula oficial, se ajusta únicamente en `complianceOf`/`ReportService` y queda registrada aquí.
4. **Exportación CSV compatible con Excel** desde Informes (resumen y cortes por cliente/tipo): BOM UTF-8, separador `;` y decimales con coma, generada en el cliente desde el mismo resumen. No se agregó una dependencia de xlsx/PDF: sin formato oficial exigido, el CSV es el intercambio auditable mínimo. El PDF/xlsx nativo queda para cuando se defina la plantilla del informe mensual.
5. **Tablero sin librería de gráficos:** tarjetas KPI (Statistic de AntD), gráfico de barras diario construido con divs y barras de progreso CSS para cortes. Cada barra lleva `title` con los valores y el gráfico tiene `role="img"` con resumen en texto; los colores cumplen el tema Aqua Ink y no dependen solo del color (siempre hay número al lado). Los KPI de riesgo/vencidos/pendientes enlazan a la bandeja filtrada (`/casos?risk=OVERDUE`, `?classificationStatus=PENDING`; `CasesPage` inicializa esos filtros desde la URL).
6. **Selector de período compartido** (7/30/90/365 días) entre Tablero e Informes, con el rango resuelto visible; el servidor valida rango invertido, fechas imposibles y extensión mayor a 366 días (`400 VALIDATION_ERROR`).

## Alternativas descartadas

- **Calcular en el cliente desde `GET /cases`:** paginaría cientos de casos para agregar, y el cumplimiento necesita los envíos, que la bandeja no expone agregados.
- **Vistas SQL/materializadas:** a este volumen (cientos de casos) las consultas directas son simples y auditables; se optimizará si el volumen lo exige.
- **Librería de gráficos (recharts/@ant-design/charts):** peso nuevo en el bundle para dos cortes simples; CSS alcanza y respeta el sistema de diseño.
- **ExcelJS/PDF en el servidor ya:** sin plantilla oficial, cualquier formato elegido sería inventor; el CSV generado en cliente con los mismos datos evita un endpoint de archivos prematuro.

## Consecuencias

- El tablero responde en vivo: con la base local actual (30 días) reportó 114 recibidos, 39 vencidos ahora y 349 pendientes de clasificar; cumplimiento en `null` porque el histórico no tiene respuestas enviadas registradas — un vacío de datos visible, no un cero engañoso.
- RF-28 queda cubierto en datos y exportación; el PDF/xlsx con formato oficial es trabajo pendiente de definición de negocio, no de infraestructura.
- Las definiciones provisionales están concentradas y documentadas en la UI («Definiciones provisionales») y en este ADR para su reemplazo cuando Discol/Jurídico las cierre.

## Verificación (2026-12-15)

- Pruebas del servicio con escenario calculado a mano (totales, cumplimiento 66.7 %, tiempo medio 12.7 días con primer-envío-por-caso, cortes por cliente/estado/responsable, foto de riesgo con festivos, serie diaria, período vacío con `null`), del contrato de período (invertido, fecha imposible, >366 días) y de la API (403 sin `reports:read`, 400 con rango inválido).
- API en vivo: `GET /reports/summary` con período por defecto resuelto en hora de Bogotá (2026-11-16 a 2026-12-15) y totales coherentes con la bandeja.
- `lint`, `format:check`, `typecheck`, `build` y `test` en verde (29 shared + 107 server).
