# ADR-038 — Hilo de correo: correo nuevo visible en la bandeja y línea de tiempo en el detalle

- **Estado:** implementado
- **Fecha:** 2026-12-16

## Contexto

El pedido vigente del usuario: «Sobre lo hilos de correo en la interfaz, ahora si es un nuevo correo no se visualiza en la lista de casos, si no en el detalle, como hilos y el link. Como ui/ux design agregar funcionalidad y visualización, mejorar la interfaz.»

Hasta ahora la bandeja solo distinguía «Nuevo» (`isUnread`, caso nunca abierto por el usuario, ADR-032) y no había forma de saber desde la lista que un caso ya abierto acababa de recibir una respuesta del peticionario: el correo solo aparecía al abrir el detalle. Además, en el detalle el hilo era una `List` genérica de Ant Design (puntos y asunto como enlace de texto), sin separación por días, sin jerarquía visual entrante/saliente ni distinción de los correos nuevos.

## Decisión

### Semántica

- `isUnread` (bandeja, «Nuevo»): el usuario nunca abrió el caso (sin fila en `case_reads`).
- `newEmailCount` (resumen del hilo): correos **INBOUND** con fecha efectiva `COALESCE(received_at, sent_at, created_at)` posterior al `read_at` del usuario en `case_reads`. Sin lectura previa es `0`: la novedad la comunica «Nuevo». Es un contador por usuario y no modifica el estado del caso.
- `CaseEmailDto.isNew`: solo en el detalle y solo si existía una lectura previa del usuario y el correo entrante es posterior; `detail()` captura el `read_at` anterior **antes** de llamar a `markCaseRead` para poder marcar los nuevos de esa visita aunque la lectura se actualice en la misma petición.
- El filtro `newEmails=true` equivale a «casos con al menos un correo entrante posterior a la última lectura del usuario» (no incluye casos nunca abiertos; para eso está `unread=true`).

### API y consultas

- `CaseDto.thread?: CaseThreadSummaryDto`: `emailCount` (entrantes), `sentResponseCount` (respuestas `SENT`), `messageCount`, `lastMessageAt`, `lastMessageDirection` (`INBOUND`/`OUTBOUND`) y `newEmailCount`. Las respuestas salientes siguen viviendo solo en `case_responses` (`status='SENT'`) y el cliente las sintetiza para el hilo, sin cambios de esquema.
- `list()` calcula el resumen con `threadStats(caseIds, viewerUserId)` solo para los casos de la página: agregados `GROUP BY case_id` sobre `email_messages` (INBOUND) y `case_responses` (SENT), más el conteo de nuevos con `JOIN case_reads` del usuario. Se añade `getCaseReadAt(userId, caseId)` y `markCaseRead` conserva su firma.
- `listCasesQuerySchema` acepta `newEmails=true|false` y `sort=activity`; `activity` ordena por la última actividad del hilo (`GREATEST(receivedAt, último INBOUND, última respuesta SENT)`), con desempate por recepción. Sin migración de base de datos.

### Bandeja

- Tarjeta: badge contextual `N correo(s) nuevo(s)` con ícono y estilo aqua sólido (`role="status"`, `aria-atomic`), visualmente distinto de la etiqueta `Tag` «Nuevo»; realce de borde de la tarjeta (`.case-card--has-new-mail`) sin cambiar el riel de marca.
- Chips del hilo: conteo de mensajes (`N mensajes`) y última actividad (`Correo recibido` / `Respuesta enviada` + tiempo relativo), compartidos por tarjeta y tabla (`.case-table__thread`).
- Filtro «Correo nuevo» en Select y chip removible, sincronizado en la URL (`?newEmails=true`); tile KPI «Correo nuevo» que alterna el filtro, y opción «Actividad reciente» en el ordenamiento (`?sort=activity`). La rejilla KPI de la bandeja pasa a `auto-fit` para acomodar los cinco tiles.
- Al abrir el detalle se invalidan `['cases']` y `['cases-new-emails-count']` para que la lista refleje la lectura sin cerrar el cajón.

### Detalle

- El hero pegajoso muestra un botón de resumen del hilo (`N mensajes` y, si aplica, `· N correos nuevos` resaltado) que lleva al ancla `#case-section-thread`.
- La sección «Hilo del caso» se rediseña como línea de tiempo conversacional oscura (Aqua Ink):
  - Cabecera con conteo de mensajes, entrantes y respuestas enviadas, y badge `N correos nuevos` cuando corresponde.
  - Separadores de día en zona horaria de Bogotá (`Hoy`, `Ayer`, fecha larga; sin año si es el año en curso).
  - Cada mensaje en `<ol>` semántico: avatar de iniciales para entrantes e ícono de envío para salientes, tarjeta con nombre, dirección textual (`Correo recibido` / `Respuesta enviada`), remitente/destinatarios y hora (`<time dateTime>`).
  - Botón explícito **Ver correo** con ícono (`EyeOutlined`, `aria-label` con el asunto) que abre `EmailViewerModal`; el asunto deja de ser el único enlace.
  - Etiqueta `Nuevo` y estilo destacado por correo nuevo; divisor `Mensajes anteriores` debajo del último correo nuevo cuando hay mensajes previos.
  - Cuerpo con `ver más` (5 líneas) y adjuntos como chips compactos descargables (entrantes); en salientes se listan los nombres de adjuntos de la respuesta.
  - Estado vacío ilustrado con `BrandedEmpty`.
- Fechas crudas de SQL: las expresiones `MAX(...)` de MariaDB llegan vía Drizzle como texto `DATETIME` sin zona; se interpretan como UTC (`...Z`) para que `lastMessageAt` no se desplace con la zona local del servidor (verificado contra la API real: antes +5 h en Bogotá, ahora coincide con el detalle).
- Accesibilidad y movimiento: `<ol>`/`<li>` con etiquetas, `aria-label` en botones de descarga y separadores, `focus-visible` global (ADR-036), `prefers-reduced-motion` anula transiciones; el layout se adapta a móvil (avatares y adjuntos más compactos).

## Alternativas descartadas

- **Guardar una marca de «correo nuevo» por caso:** se desincroniza con la lectura por usuario y mezcla la semántica de «Nuevo»; el cálculo por `read_at` es exacto y no requiere migración.
- **Calcular el hilo en el cliente consultando cada caso:** N+1 consultas y datos incompletos en la bandeja; los agregados por página resuelven en pocas consultas.
- **Usar la fecha de creación del registro (`created_at`) como fecha del correo:** la ingesta histórica crea filas en lote y desplazaría la actividad; se usa la fecha efectiva de recepción con respaldo en `sent_at`/`created_at`.
- **Mantener el hilo como `List` con enlaces de asunto:** no resolvía la lectura rápida de conversaciones largas ni hacía visible el correo nuevo en el detalle.

## Consecuencias

- La bandeja y la tabla muestran novedad del hilo sin abrir cada caso; el orden «Actividad reciente» prioriza conversaciones vivas.
- Abrir el detalle sigue marcando el caso como leído (ADR-032) y, además, limpia `newEmailCount` y la etiqueta «Nuevo» de los correos en la siguiente consulta, mientras la visita actual conserva las marcas `Nuevo` para señalar lo recién llegado.
- Sin cambios de esquema ni migraciones; el costo de `threadStats` es acotado al tamaño de página (20 por defecto).
- Prueba de carga con 10.000 casos: `sort=activity` + `threadStats` p95 ≈ 79 ms y filtro `newEmails` p95 ≈ 4 ms; resto de la bandeja y detalle sin regresiones (p95 ≤ 50 ms; tablero ≤ 102 ms).

## Verificación (2026-12-16)

- Lint, formato, typecheck completo y build de producción en verde; suite completa: **44 shared + 132 server** (incluye pruebas de resumen de hilo, `isNew`, filtro `newEmails` y orden `activity`).
- Prueba de integración contra API y MariaDB local: tras abrir un caso e insertar un correo entrante nuevo, `GET /cases?newEmails=true` incluye el caso con `newEmailCount=1` e `isUnread=false`; `sort=activity` lo coloca primero; el detalle devuelve `isNew=true` solo para el correo nuevo; tras abrirlo deja de aparecer en el filtro y `newEmailCount` vuelve a 0.
- `npm run db:load-test` (10.000 casos): todos los endpoints bajo presupuesto (p95 ≤ 102 ms) y limpieza total de los casos sintéticos.
