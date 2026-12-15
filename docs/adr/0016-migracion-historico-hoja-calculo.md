# ADR-016 — Migración del histórico de la hoja de cálculo (RF-32)

- **Estado:** implementado (mecanismo provisional; hoja real pendiente de Discol)
- **Fecha:** 2026-12-15

## Contexto

RF-32 pide importar el histórico de la hoja de cálculo actual marcando su origen como migrado. IMP-05 (revisión de la ERS) advierte que faltan la muestra de la hoja, el mapeo de columnas, las reglas de deduplicación y el plan de corte, y diferir: cómo se asignan radicados históricos, cómo se calculan plazos ya vencidos, cómo se evita que los migrados disparen alertas y una muestra anonimizada para ensayar la conciliación.

A la fecha no existe la hoja real en el repositorio. Lo que sí está migrado en la base local es el correo (ingesta IMAP), no la spreadsheet. Este ADR implementa el mecanismo con un mapeo provisional explícito y un ensayo de conciliación sobre una muestra sintética, sin cerrar las decisiones de negocio pendientes.

## Decisión

1. **Script CLI con dry-run por defecto:** `npm run db:import-history -w @pqr/server -- [--apply] <ruta.csv>`. Sin `--apply` valida y concilia sin escribir; con `--apply` importa fila a fila. CSV UTF-8 (Excel puede guardar así), parser propio sin dependencias (`spreadsheet-csv.ts`: comillas, comas, saltos dentro de celdas, BOM).
2. **Mapeo provisional de columnas** (encabezados sin acentos/mayúsculas; alias aceptados en el script):

   | Columna canónica      | Alias                                   | Regla                                                                                                       |
   | --------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
   | `fecha_recepcion`     | `fecha`, `fecha_radicacion`             | Obligatoria. `AAAA-MM-DD` o `DD/MM/YYYY`; inválida → fila omitida                                           |
   | `asunto`              | `titulo`                                | Obligatorio; vacío → fila omitida                                                                           |
   | `radicado`            | `radicado_historico`, `numero_radicado` | Opcional. Se conserva tal cual si es único; si genera uno nuevo solo cuando la fila se clasifica            |
   | `cliente`             | `codigo_cliente`                        | Código o nombre exacto del catálogo; sin resolver → queda sin clasificar y se cuenta                        |
   | `tipo`                | `tipo_pqr`, `cod_tipo`                  | Ídem con tipos de PQR                                                                                       |
   | `nombre_peticionario` | `nombre`, `peticionario`                | Opcional                                                                                                    |
   | `correo_peticionario` | `correo`, `email`                       | Vacío/inválido → placeholder `migrado-fila<N>@sin-correo.invalid` (contado), nunca un correo inventado real |
   | `estado`              | `status`                                | Español → estado de la plataforma; vacío → `RADICADA`; desconocido → `RADICADA` y se cuenta                 |
   | `responsable`         | `responsable_correo`, `asignado`        | Correo de un usuario activo → responsable; si no, sin asignar                                               |
   | `descripcion`         | `detalle`, `observaciones`              | Se guarda como nota interna del caso                                                                        |

   Muestra sintética versionada en `docs/examples/historico-ejemplo.csv` (datos ficticios `@example.com`).

3. **Clasificación y plazos al importar:** si la fila resuelve cliente **y** tipo, se clasifica con las reglas SLA vigentes a su fecha de recepción (mismo `computeTerms` de la clasificación manual) y radicado de la hoja o generado. Si falta alguno, queda `PENDING` sin plazos (conserva el radicado histórico si lo trae). `closedAt` de un caso `CERRADA` migrado se aproxima con la fecha de recepción (la hoja no trae cierre confiable). Todo caso nace `origin = MIGRATED` con evento `CREATED` (`source: SPREADSHEET_IMPORT`, número de fila) y auditoría `CASE_MIGRATED_IMPORTED`, firmado por un administrador real (las notas lo requieren como autor).
4. **Deduplicación por radicado:** contra la base y dentro del mismo archivo; la fila duplicada se omite y se reporta (nunca se actualiza el caso existente). No hay deduplicación por contenido (la hoja no tiene clave natural confiable).
5. **Alertas:** no se suprimen. Un caso migrado abierto con fecha límite pasada aparecerá vencido y podrá disparar alertas si se ejecuta `POST /cases/alerts/run`; queda como decisión operativa pendiente (IMP-05) si se quiere excluir el origen `MIGRATED` de las alertas o importar el histórico solo como consulta.

## Alternativas descartadas

- **Importar por la API/interfaz:** un trabajo único de migración con actor de sistema encaja mejor como script versionado y reejecutable; la UI de carga masiva sería superficie nueva sin muestra real que la valide.
- **Crear clientes/tipos automáticamente desde la hoja:** un error de digitación (`Acuacar` vs `ACUACAR `) crearía catálogos fantasma; sin resolver → pendiente con conteo para corrección previa.
- **XLSX binario con dependencia nueva:** el CSV UTF-8 lo produce Excel sin código nuevo y es auditable en texto; si la hoja real viene en `.xlsx`, se convierte a CSV en el paso de preparación (pendiente con la muestra).
- **Actualizar duplicados en vez de omitirlos:** reescribiría casos ya radicados en plataforma; omitir y reportar permite conciliar manualmente.

## Consecuencias y pendientes

- El mecanismo está listo para conciliar la hoja real en cuanto Discol la entregue: el dry-run produce el conteo de válidas/duplicadas/inválidas/sin-clasificar **antes** de escribir nada.
- Decisiones abiertas que este ADR no cierra: formato real de columnas, radicados históricos vs secuencia de la plataforma (convivencia de formatos), exclusión o no de `MIGRATED` en alertas, fecha de corte y si el histórico entra como casos operativos o solo de consulta.
- La muestra sintética no se importó en la base local (solo dry-run): no se ensucian datos reales con filas de ejemplo.

## Verificación (2026-12-15)

- Parser: celdas entrecomilladas con comas/comillas/saltos, comilla sin cerrar rechazada, encabezados normalizados, fechas ISO y `DD/MM/YYYY` (incl. 31/02 inválida), estados en español y desconocidos marcados.
- Servicio: importación clasificada conservando radicado histórico (plazos calculados, origen `MIGRATED`, nota descriptiva, auditoría), duplicado por radicado → `409`, y fila sin clasificar → pendiente sin radicado/plazos.
- Dry-run real sobre `docs/examples/historico-ejemplo.csv`: 4 filas → 2 válidas (1 clasificable ACU/PET, 1 pendiente por cliente sin resolver), 1 radicado duplicado en el archivo y 1 fecha imposible; 0 escrituras.
- Suite completa en verde (29 shared + 115 server).
