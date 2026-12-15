# ADR-034 — Detalle con acciones fijas, vista de tabla en bandeja y vacíos ilustrados

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Pedir explícito de diseño/UX de este ciclo, en tres frentes:

1. **Detalle del caso**: el hero (radicado/asunto) desaparecía al bajar por el hilo —perdía el contexto— y las acciones frecuentes (asignar, responder) obligaban a buscar secciones largas.
2. **Bandeja**: las tarjetas sirven para lectura rápida, pero la operación también necesita escanear muchos casos en filas densas (comparar, hacer clic en masa por vista).
3. **Estados vacíos**: el texto «Sin datos» genérico no comunica ni orienta; la identidad Discol (gota/olas Aqua Ink) puede acompañar el vacío con la acción siguiente.

## Decisión

1. **Hero pegajoso + footer de acciones en el cajón del detalle:**
   - `.case-hero` es `sticky` (fondo degradado propio, sombra) y permanece visible al desplazar el hilo.
   - Footer fijo del cajón con la **cuenta regresiva** («Vence en 4 días» / «Vencido hace…», roja si venció) a la izquierda y accesos **Asignar** / **Responder** a la derecha, que desplazan suavemente a su sección (`scroll-margin-top` para no quedar bajo el hero). Solo aparecen si el usuario tiene permiso y la acción aplica.
2. **Vista alterna de tabla en la bandeja** (`?view=table`, conmutador Tarjetas/Tabla en la fila de filtros, persistido en la URL como el resto de filtros de ADR-022):
   - Columnas pensadas para escaneo: radicado (+punto de no leído y «Nuevo»), cliente con marca, asunto/peticionario en dos líneas, estado, riesgo, responsable, recibido relativo + fecha, vencimiento con cuenta regresiva, acción «Ver detalle».
   - Clic en la fila abre el mismo detalle (misma URL `/casos/<id>`); paginación y ordenamiento siguen siendo los del servidor (ADR-022/023), sin sorter local engañoso.
3. **`BrandedEmpty` reutilizable:** ilustración lineal propia (gota, olas y estrella Aqua Ink/ámbar) con título, descripción y acción opcional, en tamaño completo y compacto. Se usa en la bandeja (ambas vistas, con botón «Limpiar filtros») y como `emptyText` de Auditoría e Informes. Reemplaza el icono+texto genérico anterior.

## Alternativas descartadas

- **Layout de dos columnas en el cajón (resumen lateral fijo):** el cajón es de 640 px; partirlo dejaría el hilo ilegible. El hero pegajoso + footer cumplen la función (contexto + acción siempre visibles) sin comprimir el contenido principal.
- **Reemplazar las tarjetas por la tabla:** las tarjetas con avance de plazo/barra son la identidad y el valor de la bandeja; la tabla es una vista alterna para escaneo denso, no un reemplazo.
- **Ilustraciones de stock/servicio externo:** dependencia y mensaje genérico; el trazo propio mantiene coherencia con logos y paleta.

## Consecuencias

- En un hilo largo nunca se pierde ni el caso (hero), ni el plazo (cuenta regresiva en el footer), ni la siguiente acción.
- La bandeja sirve a dos ritmos de trabajo (lectura tarjeta / escaneo tabla) con los mismos filtros y URL compartible.
- Los vacíos enseñan el siguiente paso («Limpiar filtros») en vez de solo declarar la ausencia de datos.

## Verificación (2026-12-15)

- Suite completa en verde (33 shared + 130 server) y build de cliente correcto.
- El servidor de desarrollo sirve `?view=table` sin errores de módulo; el conmutador persiste en la URL igual que el resto de filtros.
