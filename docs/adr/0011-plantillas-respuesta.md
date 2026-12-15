# ADR-011 — Plantillas de respuesta por tipo con variables (RF-19)

- **Estado:** implementado (textos oficiales pendientes de Discol/Jurídico)
- **Fecha:** 2026-12-15

## Contexto

RF-19 pide plantillas de respuesta por tipo, con variables (radicado, nombre, póliza). Existían la tabla `response_templates` (alcance opcional por cliente/tipo, asunto, cuerpo y `active`), el permiso `admin:templates` y la creación de borradores de respuesta con texto libre, pero ninguna API ni pantalla para administrar plantillas ni forma de aplicarlas al responder un caso.

El caso no tiene un dato de «póliza»: no hay campo ni fuente de datos en el modelo actual, así que esa variable no se puede resolver hoy. Los textos oficiales de respuesta son contenido de negocio de Discol/Jurídico y no deben inventarse como textos precargados.

## Decisión

1. **Módulo `templates`.** API administrativa `GET/POST/PATCH /api/v1/templates` con permiso `admin:templates`, contratos Zod en `shared/src/templates.ts` y pestaña **Plantillas** en Administración → Catálogos. Sin eliminación: retirar una plantilla es desactivarla, para conservar la trazabilidad de los borradores creados desde ella. Toda escritura audita antes/después.
2. **Variables cerradas y validadas al guardar.** Se soportan `{{radicado}}`, `{{nombre}}` (nombre del peticionario o su correo si no hay nombre), `{{correo}}`, `{{cliente}}`, `{{tipo}}`, `{{asunto}}`, `{{fecha}}` y `{{fechaLimite}}` (fechas `AAAA-MM-DD`). Cualquier otra variable entre `{{ }}` se rechaza con `400` al crear/editar, de modo que una plantilla nunca llega a producción con marcadores sin resolver. «Póliza» queda fuera hasta que exista el dato en el caso.
3. **Renderizado autoritativo en el servidor.** `POST /cases/:id/responses` acepta `templateId` opcional. Si viene, el servidor carga la plantilla, valida que exista (`404`), esté activa y que su alcance coincida con el cliente/tipo del caso (`409` en caso contrario; en casos sin clasificar solo aplican plantillas generales), y genera asunto y cuerpo con los datos del caso en ese momento. El borrador guarda el texto ya resuelto y la auditoría registra `templateId`/`templateName`. Sin `templateId`, el cuerpo es obligatorio como antes y el asunto por defecto sigue siendo `Re: <asunto del caso>`.
4. **Listado aplicable por caso.** `GET /cases/:id/response-templates` (`cases:read`) devuelve solo las activas cuyo alcance coincide con el caso, ordenadas de la más específica a la más general. La interfaz **Administración → Catálogos → Plantillas** administra la tabla completa (incluidas inactivas); el detalle del caso ofrece un selector con las aplicables.
5. **Edición en la interfaz = respuesta libre.** Al elegir una plantilla en el detalle del caso, la interfaz previsualiza el texto ya rellenado (misma función compartida de renderizado). Si el usuario edita asunto o cuerpo, la selección se desvincula y el borrador se guarda como texto libre, sin `templateId`. Así no hay sorpresas entre lo que se ve y lo que se envía: el servidor siempre re-renderiza desde la plantilla cuando recibe `templateId`.
6. **Sin textos precargados.** La tabla parte vacía. Los textos oficiales los cargará Discol/Jurídico por la pantalla de administración.

## Alternativas descartadas

- **Renderizar solo en el cliente:** el texto que llega al servidor dependería de la vista previa y se perdería la garantía de alcance/plantilla vigente; el servidor es la autoridad al crear el borrador.
- **Guardarla referencia en el borrador (`template_id` en `case_responses`):** requeriría migración y cambiaría el modelo; el texto resuelto en el borrador + `templateId`/`templateName` en la auditoría dan trazabilidad suficiente para RF-19/RF-20 sin tocar el esquema.
- **Permitir variables desconocidas y dejarlas tal cual:** produciría correos con `{{poliza}}` visibles para el cliente; se prefiere rechazar al guardar.
- **Eliminar plantillas:** rompería la referencia de auditoría a borradores ya creados; desactivar cumple el mismo fin operativo sin perder historial.

## Consecuencias

- RF-19 queda funcional de punta a punta sin cambios de esquema, reutilizando `response_templates` tal como estaba modelada.
- El riesgo queda en el contenido: no hay textos oficiales cargados; hasta que Discol/Jurídico los entregue, el selector del detalle estará vacío y se seguirá respondiendo con texto libre.
- «Póliza» no se renderiza: si el negocio la requiere, primero debe existir el dato (campo del caso o extracción RF-03) y después se agrega la variable a la lista cerrada.

## Verificación (2026-12-15)

- `npm run lint`, `format:check`, `typecheck`, `build` y `npm test` en verde (29 shared + 72 server): renderizado y validación de variables, CRUD con auditoría, rechazo de variables desconocidas, borrador desde plantilla con alcance válido, y rechazos `404`/`409` por plantilla inexistente, inactiva o de otro cliente/tipo.
- API en vivo: `GET /templates` parte en 0; variable `{{poliza}}` devuelve `400`; plantilla temporal genérica creada (`201`), visible en `GET /cases/:id/response-templates` del caso `ACU-2026-000001` y retirada al desactivarla; la plantilla queda inactiva en la base local de desarrollo.
