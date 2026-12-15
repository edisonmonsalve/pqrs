# ADR-020 — Visor global de auditoría y adjuntos salientes desde el hilo

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Dos huecos de uso diario detectados en la operación:

1. El permiso `audit:read` existía (Administrador, Coordinador y Auditor) y cada acción importante escribe en `audit_events` (RF-24 a RF-26), pero no había forma de consultar el registro completo fuera del detalle de un caso: el rol Auditor/Gerencia no tenía pantalla.
2. Al responder un caso no se podía adjuntar ningún archivo: ni los que ya trae el hilo (soportes que el ciudadano o la entidad enviaron y conviene devolver) ni, por ahora, archivos nuevos desde el equipo del auxiliar (no hay subida multipart en la API).

## Decisión

1. **Lector de auditoría de solo lectura:** `GET /api/v1/audit-events` (`audit:read`) con paginación y filtros por acción (texto), tipo de entidad, actor y rango de fechas (hora Bogotá, vía el parámetro de fecha). Devuelve actor con nombre (join a `users`; `null` → «Sistema»), rol, acción, entidad y antes/después JSON. Módulo `audit` separado del escritor existente (`audit.reader.ts` + controlador), sin tocar la escritura inmutable (RNF-07).
2. **Pantalla Administración → Auditoría** (`/admin/auditoria`, visible con `audit:read`): filtros por acción/entidad, tabla paginada y filas expandibles con el JSON de antes/después y metadatos de la solicitud. Pensada para revisión, no para edición: no hay acciones de escritura.
3. **Adjuntos salientes desde el hilo:** el borrador acepta `attachments: [{emailId, attachmentId}]` (máx. 10) referenciando archivos **ya almacenados** del mismo caso. El servicio los resuelve contra el caso (adjunto inexistente o de otro caso → `400`), guarda la referencia resuelta con nombre/tipo en `case_responses.attachments_json` (migración `0005_happy_runaways`) y, al enviar, lee los blobs y los adjunta al correo SMTP (`OutgoingMail.attachments` → nodemailer). Si un archivo ya no está disponible al enviar, el envío se marca `FAILED` con el motivo, igual que un fallo SMTP. El composer muestra los archivos del hilo como casillas y el borrador lista los adjuntos elegidos.
4. **Sin subida de archivos nuevos todavía:** no se agregó endpoint multipart en este ciclo. La subida desde el equipo requiere decisión de límites (tamaño/tipos), almacenamiento (blobs por SHA-256 como los entrantes) y retención; queda como incremento siguiente anotado, reutilizando `FsAttachmentStorage`.

## Alternativas descartadas

- **Exponer la auditoría solo dentro del detalle del caso:** ya existía vía eventos; el hueco era la consulta transversal por actor/acción/fecha para auditoría de gestión.
- **Adjuntar copiando blobs al crear el borrador:** duplicaría almacenamiento; la referencia por adjunto del hilo es suficiente y trazable al correo origen.
- **Subida multipart inmediata con multer:** suma superficie (límites, antivirus futuro, CSRF de formularios) antes de validar con operación si alcanza con reutilizar el hilo; se hará como incremento dedicado.

## Consecuencias

- El rol Auditor por fin tiene su pantalla; Coordinador y Administrador también ven el registro completo sin pasar por cada caso.
- Responder con soportes del hilo queda cubierto de punta a punta (borrador → adjunto SMTP), verificado en vivo con un borrador real (sin enviar) cuyo adjunto resuelve nombre y tipo correctos.
- La subida de archivos nuevos desde la interfaz sigue pendiente (ADR lo deja explícito para no prometerla en silencio).

## Verificación (2026-12-15)

- API: `403` sin `audit:read`; respuesta paginada `{data, meta}` para auditores; adjunto inexistente en borrador → `400`.
- Servicio: borrador con adjunto resuelto (nombre/tipo desde el caso) y envío con el contenido adjunto en el correo saliente (mailer falso).
- En vivo: `GET /audit-events` devolvió 206 eventos con actor/acción correctos; borrador creado sobre un caso real con `image.png` del hilo como adjunto (estado `DRAFT`, no enviado).
- Suite completa en verde (29 shared + 119 server); migración `0005` aplicada.
