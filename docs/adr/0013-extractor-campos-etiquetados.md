# ADR-013 — Extractor de campos etiquetados del correo (RF-03)

- **Estado:** implementado (formato Acuacar; Surtigas pendiente de análisis)
- **Fecha:** 2026-12-15

## Contexto

RF-03 pide extraer los campos etiquetados del cuerpo y marcar como faltantes los vacíos. La ERS supone que los correos de Acuacar mantienen un formato de campos etiquetados (póliza, nombre, documento, teléfono, dirección, descripción) y que el correo de Surtigas debe analizarse aparte. Hasta hoy la ingesta guardaba remitente/asunto/cuerpo, pero ningún campo estructurado del formulario.

Antes de diseñar se inspeccionó la estructura del corpus histórico local (411 `.eml` parseados con el parser del proyecto, solo etiquetas y conteos, sin valores): ~330 correos traen una tabla HTML de dos columnas «etiqueta | valor» con las filas Póliza, Nombre completo, Cedula, Correo Electrónico, Teléfono de contacto (celular y/o fijo), Dirección y Descripción solicitud del usuario, a veces repetida en reenvíos. No se encontró un formato etiquetado equivalente atribuible a Surtigas en el corpus.

## Decisión

1. **Extractor puro `mail-fields.ts`** en el módulo de ingesta. Estrategia en dos capas, sin dependencias nuevas:
   - **HTML primero:** se recorren las filas `<tr>`; si la primera celda coincide (sin acentos ni mayúsculas) con una etiqueta conocida, el valor es el resto de celdas unidas (se descartan celdas separadoras `:`/`-`). Cubre el formato Acuacar real, incluidas variantes con spans anidados.
   - **Texto plano de respaldo:** líneas «Etiqueta: valor» o etiqueta sola seguida del valor en las líneas siguientes (hasta la próxima etiqueta, una marca de fin —cabecera reenviada, aviso legal— o dos líneas vacías tras empezar el valor; se omiten líneas separadoras).
   - La primera aparición con valor manda (un reenvío no pisa lo ya extraído). Valores recortados por campo (póliza 64, documento 32, teléfono 32, descripción 2000, etcétera).
2. **Almacenamiento en `cases.mail_fields_json`** (migración `0004_concerned_micromacro`: columna JSON nullable), con la forma de `StoredMailFields` de `@pqr/shared`. Es el mismo patrón que `recipients_json`: metadatos estructurados del caso sin tocar el correo crudo. Los faltantes no se guardan: se calculan (`missingMailFieldKeys`) al componer el DTO, para que la lista de obligatorios tenga una sola fuente (`MAIL_FIELD_KEYS`).
3. **Momento de extracción:** al ingerir (caso nuevo o correo adjunto a un hilo; en el adjunto solo se adopta si el caso aún no tenía extracción). Los casos manuales no tienen campos (`mailFields: null` en el detalle).
4. **Exposición:** `CaseDetailDto.mailFields` (campos + `missingFields`) y sección «Datos extraídos del correo» en el detalle del caso, con los vacíos marcados «Faltante». La lista de casos no cambia (los campos son evidencia del correo origen, no de la bandeja).
5. **Backfill histórico idempotente:** `npm run db:extract-mail-fields` recorre los correos de los casos sin extracción (texto en BD + HTML en archivo) y guarda la primera extracción con al menos un campo. Solo registra conteos, nunca valores. Los casos sin ningún campo reconocible quedan `null` y se re-revisan en cada ejecución sin escribir nada.
6. **Variables de plantilla ampliadas:** con el dato ya disponible, `{{poliza}}`, `{{documento}}`, `{{telefono}}` y `{{direccion}}` se suman a las variables RF-19 (se resuelven vacías si el caso no las trae). Se actualizan ADR-011 y las pruebas que trataban `{{poliza}}` como desconocida (ahora se usa `{{contrato}}`).

## Alternativas descartadas

- **Columnas individuales por campo en `cases`:** siete columnas nuevas y más migración para datos que solo se leen completos desde el detalle; el JSON sigue el patrón existente y admite campos de Surtigas cuando se analicen.
- **Tabla separada `case_mail_fields`:** más consultas (join por detalle) sin beneficio actual: ningún listado filtra por póliza/documento.
- **DOM completo (cheerio) para el HTML:** dependencia nueva para leer filas de tabla; el recorrido por `<tr>/<td>` con regex es suficiente y verificable con el corpus real.
- **Guardar el texto con etiquetas tal cual y extraer al leer:** repetiría el parseo en cada consulta del detalle y los faltantes no serían estables ante cambios del extractor.

## Consecuencias

- Los correos nuevos con formato Acuacar llegan con póliza/documento/teléfono/dirección/descripción estructurados y sus faltantes visibles; los de Surtigas (y cualquier otro formato) quedan `mailFields: null` hasta analizar su formato — comportamiento degradado explícito, no error.
- RF-19 puede citar la póliza real del caso en las respuestas.
- La extracción es heurística: una etiqueta genérica como «Teléfono:» en una firma podría capturarse en texto si no hubo tabla HTML. Se mitiga con la prioridad HTML, la primera aparición con valor y el tope de líneas; el riesgo residual queda documentado y el detalle muestra lo extraído para revisión humana.
- Pendiente de negocio: el formato de Surtigas (RF-03 lo deja como análisis aparte) y si en el futuro la bandeja debe filtrar por póliza (ahí sí haría falta índice/columna relacional).

## Verificación (2026-12-15)

- Pruebas unitarias del extractor (tabla HTML Acuacar, texto con etiqueta+valor y «Etiqueta: valor», filas de 3 celdas, entidades HTML, mezcla HTML/texto, cuerpo sin etiquetas, duplicados por reenvío), de ingesta (campos en el caso creado y `null` sin etiquetas) y de plantillas con las nuevas variables.
- Backfill real ejecutado dos veces: primera pasada 326/411 casos actualizados (póliza 286, documento 286, nombre 293, correo 287, dirección 120, teléfono 178, descripción 287); segunda pasada 0 actualizaciones (idempotente).
- API en vivo: el detalle de casos con extracción devuelve `mailFields` completo con `missingFields: []` o la lista correspondiente; los casos sin formato devuelven `null`.
- Migración `0004` aplicada en la base local (`ALTER TABLE cases ADD mail_fields_json json`).
