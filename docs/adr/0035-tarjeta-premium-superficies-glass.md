# ADR-035 — Tarjeta de caso premium y superficies glass en toda la interfaz

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Feedback de diseño sobre el ciclo anterior: la tarjeta del caso —la pieza más vista de la plataforma— necesitaba un salto creativo/profesional (identidad de marca visible, jerarquía clara), y varios componentes seguían con fondos **grises** ajenos a la paleta Aqua Ink: inputs y selectores flotantes, el selector de fechas (`DatePicker`), el conmutador de vista de la bandeja, los formularios emergentes (modales) y el cajón del detalle. La causa raíz era doble: el token `colorFillAlter` apuntaba a un azul-grisáceo (`#16233A`) y ninguna regla propia cubría esas superficies.

## Decisión

1. **Superficies glass unificadas** (bloque final del CSS, manda por cascada):
   - Inputs, selects, number y picker de fecha: fondo `rgba(6,32,38,.55)`, borde aqua translúcido, hover más claro y foco con anillo turquesa — adiós al relleno gris de hover/foco de AntD.
   - Segmented (conmutador Tarjetas/Tabla): pista oscura aqua con borde, thumb e ítem seleccionado en teal institucional.
   - Modales, cajón, popovers y panel del calendario: `rgba(8,38,46,.94)` con `backdrop-filter: blur(18px) saturate(1.4)` (con prefijo `-webkit-`), borde aqua y sombra profunda; cabeceras transparentes separadas por línea aqua suave. El calendario tiñe selección y hora en teal.
   - Token del tema: `colorFillAlter` pasa a `#0B2E36` (teal oscuro) y se fija `colorBgElevated #0C2B33`, para que cualquier componente que noia pase por CSS propio también nazca en paleta.
2. **Tarjeta de caso premium:**
   - Fondo degradado aqua translúcido con borde luminoso; al pasar el cursor se eleva 2px con glow turquesa.
   - **Riel lateral por marca**: degradado cielo→teal (Acuacar), naranja (Surtigas) o teal (genérico), con resplandor.
   - **Watermark de marca**: pictograma grande (88px) rotado −8° al 7% de opacidad tras el contenido — presencia sin ruido.
   - **Logo oficial más grande** en el chip de cliente (tile blanco 34px de alto, imagen hasta 118px) sobre el nombre.
   - Cuenta regresiva en Archivo 21px con cifras tabulares (rojo si venció), barra de avance en degradado teal→cielo (rojo si venció).
3. La identidad por cliente se detecta del nombre comercial (`Acuacar`/`Surtigas`) — el `CaseDto` no expone el código; si mañana se agrega, la detección por código queda como refuerzo en `ClientBrand`.

## Alternativas descartadas

- **Retocar solo el token del tema:** seguirían grises los estados hover/foco y los paneles (calendario, modales), que es donde el usuario notaba el gris.
- **Glass total también en tarjetas de contenido (informes/contenedores):** el blur es para capas flotantes/navegación; en superficies de lectura el fondo casi sólido es más legible. La tarjeta usa degradado translúcido sutil, no blur.
- **Ilustración fotográfica de fondo en la tarjeta:** compite con el texto y baja el contraste; el watermark vectorial al 7% da identidad sin lastimar legibilidad.

## Consecuencias

- Todo el sistema se siente del **mismo material**: navegación flotante, desplegables, fechas, modales y cajón comparten fondo, blur, borde y sombra.
- La tarjeta comunica en orden: marca (riel+logo+watermark) → radicado/novedad → asunto → peticionario → plazo en cuenta regresiva grande.
- Riesgo visual acotado: reglas aditivas al final del CSS; si una superficie se ve rara en un navegador sin `backdrop-filter`, degrada a fondo translúcido sólido equivalente.

## Verificación (2026-12-15)

- Typecheck, lint, formato, suite completa (33 shared + 130 server) y build de producción en verde.
- El dev server sirve la bandeja y el módulo del detalle actualizados; tokens del tema ajustados (`colorFillAlter`, `colorBgElevated`).
