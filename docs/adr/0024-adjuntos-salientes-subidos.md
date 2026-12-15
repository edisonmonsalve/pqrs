# ADR-024 — Subida de archivos nuevos para adjuntar a respuestas y enlace directo por caso

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

ADR-020 permitió adjuntar a una respuesta los archivos que ya trae el hilo del caso, pero no archivos **nuevos** desde el equipo del auxiliar (soportes generados en la operación). Era el incremento siguiente natural. En la misma línea de UX, el detalle del caso no tenía URL propia: no se podía enviar a un compañero «mira este caso» ni recargar conservando el detalle abierto.

## Decisión

1. **Subida multipart autenticada:** `POST /api/v1/cases/:id/response-attachments` (`cases:reply`, campo `file`, `multer` en memoria, máx. 10 MB, 1 archivo). Se verifica que el caso exista (404 si no) y el archivo se guarda como **blob por SHA-256** con el mismo esquema de los adjuntos entrantes (`blobs/<xx>/<sha256>`, escritura atómica vía `FsAttachmentStorage`): deduplicado y sin claves nuevas que respaldar. Devuelve `{storageKey, filename (solo basename), contentType, sizeBytes}`.
2. **Referencias unificadas en el borrador:** `attachments` acepta dos formas — del hilo (`{emailId, attachmentId}`, ADR-020) o subido (`{storageKey, filename, contentType}`) — y al guardar se normaliza a `ResponseAttachmentRef` con `emailId/attachmentId` nulos para subidos. Las claves subidas deben empezar por `blobs/` (validación en el servicio): nunca se leen rutas fuera del namespace de blobs. Al enviar, cada referencia se lee de su fuente (hilo o blob) y viaja como adjunto SMTP; si falta, el envío queda `FAILED` con el motivo.
3. **Composer:** botón «Adjuntar archivo nuevo» (subida por archivo con `apiUpload` autenticado y reintento tras refresh), lista de subidos con su tamaño y quitar; convive con las casillas de archivos del hilo. El total sigue acotado a 10 adjuntos por respuesta (esquema).
4. **Enlace directo `/casos/<id>`:** la ruta carga la misma bandeja con el detalle abierto; abrir un caso empuja la URL con su id (el botón atrás cierra el detalle) y cerrarlo la devuelve a `/casos` conservando los filtros en la query. El detalle suma botón «Copiar enlace». La ruta con id inválido la resuelve la bandeja (detalle en error → estado vacío), no un 404.

## Alternativas descartadas

- **Subir como base64 en JSON:** duplicaría el-formato en +33 % y choca con el límite de cuerpo de 1 MB de la API; multipart es el mecanismo correcto para archivos.
- **Tabla propia de subidos:** la referencia al blob + nombre/tipo en el propio borrador es suficiente trazabilidad (mismo criterio que las referencias del hilo en ADR-020); una tabla soloserviría para GC de huérfanos, que queda como mejora futura si los subidos sin borrador se acumulan.
- **Ruta `/casos/<id>` como página separada:** duplicaría la bandeja entera; reutilizarla con el detalle abierto mantiene un solo lugar de trabajo.

## Consecuencias

- El auxiliar puede adjuntar soportes nuevos (PDF/Word/imagen del equipo) junto con archivos del hilo, con deduplicación por contenido y el mismo respaldo de `data/uploads`.
- Los blobs subidos que nunca llegan a un borrador quedan huérfanos en almacenamiento (ocupan su hash una sola vez); sin GC por ahora, documentado.
- El enlace por caso hace compartible cualquier detalle (auditoría, coordinación) sin perder los filtros de la bandeja.

## Verificación (2026-12-15)

- Servicio: subida como blob con clave por contenido (mismo contenido → misma clave), nombre saneado a basename, borrador con adjunto subido que viaja en el envío, y rechazo de claves fuera de `blobs/`.
- API: multipart 201 con la referencia; sin archivo → `400 VALIDATION_ERROR`; sin permiso → `403`.
- En vivo: subida de un `.txt` de prueba (44 bytes) → blob `blobs/41/41f6…`; borrador creado sobre un caso real con ese adjunto (estado `DRAFT`, no enviado).
- Suite completa en verde (29 shared + 123 server).
