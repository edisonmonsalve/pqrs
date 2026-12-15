# ADR-007 — Ingesta IMAP idempotente y con cuarentena

- **Estado:** implementado provisionalmente (disparo manual por endpoint, sin worker programado); buzón único por entorno
- **Fecha:** 2026-12-14

## Contexto

RF-01 a RF-06 exigen leer los buzones de Acuacar y Surtigas, asociar respuestas al hilo correcto, conservar adjuntos y no duplicar casos si el proceso se reinicia. La revisión REV-05 identificó casos límite: mensajes sin `Message-ID`, reenvíos, correos del propio equipo, spam, adjuntos sobredimensionados y buzones con `UIDVALIDITY` renovado.

## Decisión propuesta

- Un worker de ingesta separado del proceso HTTP, con bloqueo por buzón para evitar dos lectores simultáneos.
- Estado por buzón: `uid_validity` y `last_uid`. Si `UIDVALIDITY` cambia, se reinicia la sincronización sin reprocesar lo ya guardado.
- Cada mensaje se guarda como `.eml` crudo en almacenamiento de objetos (volumen local en desarrollo, S3-compatible en producción) y se registra en `email_messages`.
- **Idempotencia en dos niveles:** único `(mailbox_id, message_id)` y huella SHA-256 del encabezado + cuerpo + remitente como respaldo cuando falta `Message-ID`.
- Hilo por `In-Reply-To` y `References`; si no hay coincidencia, se crea un caso nuevo con radicado provisional.
- Un mensaje que no se puede clasificar con confianza no se descarta: queda en cuarentena con motivo y se muestra en la bandeja "por clasificar".
- Todo el procesamiento de un mensaje ocurre en una transacción; los archivos se escriben antes de confirmar la transacción y se limpian si esta falla.
- Se ignoran mensajes del propio dominio y se marcan como `AUTO_REPLY` los autorespondedores para no reabrirlos.

## Actualización 2026-12-15 (implementación)

- Los archivos de correo —crudo `.eml`, HTML y adjuntos— se guardan en `data/uploads` (volumen `uploads_data` en Docker), fuera de `tmp`; MariaDB conserva metadatos, `body_text` y rutas relativas (`raw_path`, `body_html_path`). Ya no se almacena el HTML en `email_messages`.
- Cada mensaje nuevo usa `<caseId>/<emailId>.eml` y `<caseId>/<emailId>.html`; así una respuesta adjunta al hilo no pisa el `.eml` original. Los adjuntos históricos usaban `<caseId>/<uuid><ext>`; desde ADR-009 se guardan como blobs direccionados por SHA-256 y el HTML referencia los adjuntos inline mediante URLs internas en lugar de embeber `data:image` base64.
- La idempotencia consulta `message_id_hash` o `fingerprint`; si dos lectores compiten y la restricción única rechaza la transacción (`ER_DUP_ENTRY`), se trata como duplicado. Los archivos escritos antes de la transacción se eliminan si esta falla.
- `GET /cases/:id` expone `hasHtml` y el visor obtiene el HTML bajo demanda con `GET /cases/:id/emails/:emailId/html`, lo sanea con DOMPurify y lo muestra en un iframe `sandbox`.
- Migración expand/contract: `0002_left_boomer.sql` agrega `body_html_path`; `npm run db:externalize-email-html` movió los 382 HTML históricos (18 correos no tenían HTML) a archivos; `0003_free_baron_strucker.sql` elimina `body_html`. `email_messages` pasó de ~247,5 MB a ~3,8 MB y el respaldo lógico de ~172 MB a ~0,62 MB. `npm run db:migrate` detecta bases existentes con `body_html`, aplica primero la migración expand, externaliza los HTML y solo entonces ejecuta la contract, por lo que es seguro tanto en bases nuevas como en instalaciones previas.

## Consecuencias

- La bandeja de entrada del buzón no se modifica de forma destructiva; se usan marcas y UID.
- Se necesita una decisión de negocio sobre qué buzones leer y cómo tratar respuestas enviadas por fuera de la plataforma (REV-06 y punto 6 de decisiones pendientes).
- La cuarentena es visible, no silenciosa: el auxiliar puede clasificar manualmente.
- Sin corpus real de correos no se puede medir la tasa de acierto del extractor; la implementación espera ese insumo.
