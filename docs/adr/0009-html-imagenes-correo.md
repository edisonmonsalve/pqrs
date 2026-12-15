# ADR-009 — HTML e imágenes de correo: blobs por contenido y referencias a adjuntos

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Los correos que inyecta el proveedor IMAP suelen repetir cada imagen en dos formatos dentro del mismo mensaje: como parte MIME adjunta y como `data:image/...;base64,...` embebido en el HTML. En los 400 correos históricos, los 382 HTML pesaban ~235 MiB, de los cuales ~226 MiB eran base64 de 2.778 imágenes que ya existían como adjuntos del mismo correo. Además, firmas y logos reutilizados entre correos duplicaban archivos porque cada adjunto se guardaba con una clave única `<caseId>/<uuid><ext>`.

El `.eml` crudo es la fuente canónica y no debe modificarse. El visor ya obtiene el HTML bajo demanda, lo sanea con DOMPurify y lo muestra en un iframe `sandbox`, pero el HTML resultante seguía siendo autosuficiente y pesado.

## Decisión

1. **Adjuntos direccionados por contenido.** Todo adjunto (y toda imagen inline que no venga como parte MIME separada) se guarda una sola vez en `blobs/<sha256[:2]>/<sha256>`. Varias filas de `attachments` pueden compartir la misma `storage_key`; la base conserva metadatos, `sha256` y la relación con el correo. La escritura es atómica (archivo temporal + `rename`) y la limpieza tras una transacción fallida solo elimina blobs que ninguna fila referencia.
2. **HTML liviano con referencias internas.** Al ingerir, la ingesta reemplaza cada `data:image/...;base64,...` por `https://assets.pqr.invalid/<attachmentId>` (dominio reservado, nunca público) y reemplaza los `cid:` resueltos contra el `Content-ID` de los adjuntos del mismo correo. Si una imagen `data:` no tiene adjunto equivalente, se registra como adjunto nuevo y también se reutiliza su blob por SHA-256. El HTML guardado queda en pocos KiB/MiB y conserva el diseño, estilos, enlaces y estructura original.
3. **Carga autenticada en el visor.** El cliente saneado con DOMPurify detecta solo los IDs de assets que pertenecen al correo mostrado, descarga cada adjunto con `Authorization: Bearer` mediante el endpoint autenticado existente, crea `object URLs` temporales y los sustituye en el HTML antes de inyectarlo en el iframe `sandbox`. Así no se expone un endpoint público de imágenes ni se necesita llevar el token en etiquetas `<img>`. Si un asset falla, el visor muestra el HTML y advierte que faltan imágenes.
4. **Migración histórica idempotente.** `npm run db:optimize-email-assets` (script `server/src/infra/db/optimize-email-assets.ts`) reprocesa los HTML existentes y normaliza los adjuntos a blobs, verificando el SHA-256 antes de escribir y eliminando únicamente los archivos antiguos que quedaron sin referencias. El `.eml` no se toca y sirve para regenerar cualquier contenido. La limpieza de duplicados dentro de un mismo correo conserva la primera fila como referencia inline; las demás siguen descargables.

## Alternativas descartadas

- **Mantener `data:image` y comprimir HTML con gzip/brotli en disco:** reduce el disco pero obliga a descomprimir en cada lectura, no elimina la duplicación con adjuntos y sigue enviando ~226 MiB por la API al abrir el visor.
- **Eliminar los adjuntos duplicados que coinciden con imágenes inline:** rompe la descarga de adjuntos originales y la trazabilidad del MIME; además hay imágenes inline que no son adjuntos separados. Se prefiere deduplicar por blob y conservar las filas.
- **Servir las imágenes con URL pública o firmada por query:** amplía la superficie de exposición de datos personales y de contenido de correos. La carga autenticada por blob en el cliente evita nuevas rutas públicas.
- **Configurar una URL base `/api/...` directamente en el HTML:** el iframe `sandbox` sin origen no envía el token Bearer ni cookies de forma fiable y requeriría exponer la sesión en cada `<img>`. El reemplazo por `object URLs` mantiene el aislamiento actual.
- **Reescribir el `.eml`:** perdería fidelidad y la fuente canónica de auditoría; el `.eml` se conserva intacto.

## Consecuencias

- El HTML guardado ya no es autocontenido: requiere que los adjuntos referenciados existan en el almacenamiento. Es el mismo requisito que ya tenían las descargas; los blobs se respaldan junto con `.eml`/HTML en `data/uploads` (o `uploads_data` en Docker).
- Los blobs no tienen extensión en la ruta; el nombre y `content_type` siguen en MariaDB y las descargas mantienen sus cabeceras. Las rutas históricas antiguas `attachments.storage_key` se normalizan en la migración.
- El visor hace una petición autenticada por imagen única del correo y libera los `object URLs` al cerrar/cambiar de correo. El HTML por correo se reduce drásticamente y el tiempo de apertura mejora.
- Los `cid:` que referencian partes MIME ausentes en el propio mensaje (por ejemplo, HTML reenviado que conserva citas de un correo anterior) no se pueden resolver; se conservan sin cambios. En la carga histórica hay 26 referencias de este tipo en un correo.

## Verificación de la migración local (2026-12-15)

- HTML: 382 revisados, 245 reescritos; 2.778 imágenes `data:image` reemplazadas, 0 sin coincidencia; 235,3 MiB → 9,4 MiB.
- Adjuntos: 723 grupos por SHA-256, 2.094 filas actualizadas a `blobs/...`, 2.094 archivos duplicados eliminados; 281,9 MiB en 2.094 archivos → 265,0 MiB en 723 blobs (16,8 MiB deduplicados entre correos).
- `data/uploads`: 2.876 archivos / 918 MiB → 1.505 archivos / 675,2 MiB (400 `.eml` + 382 HTML + 723 blobs). Cero faltantes, cero huérfanos, cero hashes de blob incorrectos y cero adjuntos con clave antigua.
- Segunda ejecución de `npm run db:optimize-email-assets`: 0 reescrituras, 0 actualizaciones y 0 eliminaciones (idempotente).
- API en vivo: `GET /api/v1/cases/:id/emails/:emailId/html` devuelve 200 con el HTML sin `data:image` y URLs de assets; la descarga autenticada del adjunto referenciado devuelve 200 `image/png` y un caso incorrecto devuelve 404.
- La base no cambia de esquema por esta optimización; el respaldo lógico de MariaDB y el de `data/uploads` deben coordinarse (ver runbook DBA).
