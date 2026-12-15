# ADR-037 — Case Card: columna de marca con logo oficial y anillo de plazo

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

La tarjeta del caso es la pieza más vista de la bandeja (ADR-032/035). Feedback del usuario en este ciclo:

1. La marca del cliente quedaba dispersa: el logo vivía solo en un chip entre otros chips y el watermark flotaba sin alineación clara respecto a los demás datos.
2. Si el caso **no está clasificado**, no debe mostrarse logo de Acuacar/Surtigas: debe quedar en blanco.
3. El avance del plazo se leía en una barra horizontal secundaria; un indicador circular junto a la cuenta regresiva se escanea más rápido.

## Decisión

1. **Columna de marca a la izquierda** (`.case-card__brand-col`), separada del contenido por una línea punteada aqua:
   - Con cliente identificado: tile blanco de 68×52 px con el **logo oficial** (`/brands/acuacar-logo.jpg` / `surtigas-logo.png`, `object-fit: contain`, con resorte a `logoError` → pictograma de respaldo) y debajo el nombre del cliente en Archivo.
   - Sin clasificar (`clientName` nulo o marca genérica): tile punteado **vacío, sin logo** y el texto «Por clasificar» atenuado — cumple «dejarlo en blanco» sin romper la estructura de la tarjeta.
   - En pantallas ≤760px la columna pasa a fila horizontal con borde punteado inferior, alineada con el resto de datos.
2. **Cliente fuera de los chips**: el chip de cliente desaparece de la fila de chips (queda solo tipo y origen), porque la marca ya tiene su columna propia y jerarquía superior.
3. **Watermark realineado**: centrado sobre el área principal descontando la columna de marca (~110px) y la columna lateral de vencimiento (~250px): `left: calc(50% - 77px)`, centrado vertical, rotación −8°, opacidad 0.12, detrás del contenido.
4. **Anillo de plazo** (`DeadlineRing`): SVG de 56px con el porcentaje de avance en el centro (`role="img"`, `aria-label` con el %), trazo turquesa y rojo si venció, junto a la cuenta regresiva en Archivo 21px y las fechas de vencimiento/meta interna. Reemplaza la barra horizontal de progreso (el dato se lee al instante sin medir longitudes).
5. **Asunto a dos líneas** con truncamiento (`-webkit-line-clamp: 2`) y `title` completo al pasar el cursor; punto de no-leído con pulso suave (anulado si el usuario prefiere movimiento reducido, ADR-036).

## Alternativas descartadas

- **Mantener el logo solo en el chip:** seguía diluido entre tipo/origen y no resolvía la alineación pedida.
- **Ocultar por completo la columna si no hay cliente:** la tarjeta saltaría de ancho entre filas clasificadas y sin clasificar; el tile vacío punteado mantiene la retícula estable y comunica «pendiente de clasificar».
- **Mantener barra + anillo a la vez:** redundancia visual; el anillo lleva el % escrito, así que la barra no aporta información nueva.

## Consecuencias

- Lectura en orden fijo: **marca → radicado/estado → asunto → peticionario → plazo (anillo + cuenta regresiva)**.
- Los casos sin clasificar se reconocen por el tile en blanco, sin falsos logos.
- La tarjeta conserva `focus-within` (ADR-036) y el hover con glow (ADR-035); `prefers-reduced-motion` apaga el pulso del punto de no-leído.

## Verificación (2026-12-15)

- Lint, formato, typecheck completo y build de producción en verde; suite completa sin regresiones (33 shared + 130 server).
- El logo con error de carga cae al pictograma de respaldo sin romper el layout (`onError` → `logoError`).
