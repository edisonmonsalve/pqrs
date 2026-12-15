# ADR-036 — Pase profesional UI/UX: foco visible, movimiento reducido, scrollbars y responsive

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Pedir explícito: buena interfaz con estándares profesionales de UI/UX. La plataforma ya tiene sistema propio (AntD + tokens Aqua Ink, ADR-008/023/035), así que el trabajo fue aplicar los principios del skill `ui-styling` (tokens consistentes, **accesibilidad primero**, jerarquía visual, responsive mobile-first, micro-interacciones) sobre ese sistema, sin migrar de librería.

## Decisión

1. **Foco visible global:** `:focus-visible` con anillo turquesa de 2px y offset en todo elemento interactivo; la tarjeta de caso se ilumina con `:focus-within` cuando su botón de asunto recibe foco por teclado.
2. **Movimiento respetado:** transiciones uniformes de 180ms en controles y `@media (prefers-reduced-motion: reduce)` que las anula y el scroll suave de anclas.
3. **Detalles de marca en chrome:** selección de texto turquesa translúcida y scrollbars finas con thumb teal (webkit + `scrollbar-color` estándar) en toda la app, incluido el cuerpo del correo.
4. **Superficies adaptativas al viewport:** el cajón del detalle usa `min(640px, 100vw)` y el visor de correo `min(880px, 100vw − 32px)` — en pantallas angostas ya no se corta el contenido ni aparecen scrolls horizontales de página.
5. **Sin migración a Tailwind/shadcn:** el sistema AntD + tokens propios ya cubre componentes, temas y accesibilidad base; cambiar de stack reescribiría toda la interfaz sin ganancia para el usuario. Del skill se adoptan los principios (tokens, jerarquía, foco, responsive, consistencia), no las librerías.

## Consecuencias

- Navegación por teclado siempre visible; usuarios con vestibular sensible no reciben animaciones.
- El pulido es aditivo (CSS al final de la cascada + dos anchos): reversible y sin tocar lógica.
- Pendiente si se quiere ir más lejos: auditoría WCAG completa con lector de pantalla y pruebas con teclado de punta a punta en cada pantalla.

## Verificación (2026-12-15)

- Lint, formato, typecheck, suite completa (33 shared + 130 server) y build de cliente en verde.
