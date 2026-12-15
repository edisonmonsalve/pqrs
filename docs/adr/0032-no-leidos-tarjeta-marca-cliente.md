# ADR-032 — No leídos por usuario, tarjeta jerarquizada y marca por cliente

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

No había forma de saber qué correos/casos eran **nuevos** para cada usuario (como el «no leído» de un cliente de correo): la ingesta no marcaba nada y la bandeja mezclaba lo ya revisado con lo entrante. Además, la tarjeta del caso presentaba la información en orden plano (metadatos antes que lo urgente), y los correos de Acuacar/Surtigas no se distinguían visualmente.

## Decisión

1. **Lectura por usuario (`case_reads`, migración `0007`):** tabla `(case_id, user_id, read_at)` con PK compuesta. Abrir el detalle de un caso **marca leído** para ese usuario (si falla el registro, el caso igual se muestra); otro usuario conserva su propio estado. El listado de la bandeja incluye `isUnread` cuando hay sesión (una consulta extra de ids leídos por página, no por fila).
2. **Filtro «No leídos»** (`?unread=true` → `NOT EXISTS` en `case_reads` para el usuario en sesión), expuesto en la fila de filtros con su chip y persistido en la URL como el resto (ADR-022). Sin sesión no aplica (el endpoint siempre va autenticado).
3. **Tarjeta con jerarquía de lectura:**
   - Primera línea: punto de no-leído + radicado (Archivo) + «Nuevo» + clasificación/estado/riesgo.
   - Asunto en Archivo, dos líneas.
   - Peticionario en énfasis (nombre en blanco fuerte, correo y tiempo relativo «hace 2 h»).
   - Chips: **marca del cliente** (icono + nombre), tipo y origen (Correo/Manual/Migrado).
   - Lado derecho: **cuenta regresiva en Archivo grande** («Vence en 4 días» / «Vencido hace 2 días», en rojo si venció), fecha límite corta, barra de avance y meta interna; responsable con avatar.
4. **Marca por cliente (`ClientBrand`):** gota teal para Acuacar, flama naranja para Surtigas (por código o nombre, y por dominio en el avatar del visor de correo), genérica en slate para otros. Es un pictograma nuestro, no el logo oficial de ninguna empresa.

## Alternativas descartadas

- **Marcar leído al listar/previsualizar en la bandeja:** el gesto «abrí el caso» es el detalle; la fila tiene asunto/peticionario pero no el hilo completo.
- **Columna `read_at` global en `cases`:** confundiría lectores (un caso leído por el coordinador seguiría siendo nuevo para el auxiliar); el estado es por usuario.
- **Usar los logos oficiales de Acuacar/Surtigas como imágenes:** no hay activos autorizados en el repo y las marcas de terceros no deben versionarse sin permiso; el pictograma comunica el cliente sin suplantar identidad.

## Consecuencias

- Cada usuario ve su bandeja «como correo»: lo nuevo se distingue (punto + Nuevo + borde), se puede filtrar y desaparece al abrir el detalle.
- La tarjeta responde en un vistazo: ¿qué es?, ¿de quién?, ¿cuánto queda? — en ese orden.
- `case_reads` crece una fila por usuario×caso abierto (acotado y en cascada al borrar casos).

## Verificación (2026-12-15)

- Pruebas: listado con `isUnread` por usuario, detalle que marca leído, otro usuario sigue viéndolo nuevo, filtro `unread` excluye lo leído.
- En vivo: página con 5/5 no leídos → abrir detalle → `isUnread=false` en la respuesta y en el listado siguiente; el filtro `unread=true` (420) ya no contiene el caso abierto.
- Suite completa en verde (33 shared + 130 server).
