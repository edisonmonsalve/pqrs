# ADR-008 — Frontend React con Ant Design y tokens de los diseños

- **Estado:** aceptado
- **Fecha:** 2026-12-14

## Contexto

La ERS exige React + TypeScript + Ant Design. Existen tres diseños PNG (bandeja, detalle, tablero) con una identidad visual consistente. La revisión de diseño (IMP-07, IMP-08) encontró flujos y estados sin cubrir.

## Decisión

- Vite + React 19 + TypeScript, React Router en modo `createBrowserRouter`, TanStack Query para estado del servidor y Ant Design 6 para componentes.
- Tema Ant Design construido sobre los tokens extraídos de los PNG: fondo `#F6F7F9`, superficie `#FFFFFF`, borde `#E2E8F0`, texto `#0F172A`, secundario `#475569`, primario `#0B5CAD`, radios de 8–12 px y tipografía Inter local.
- Toda la interfaz en español, con fechas en `America/Bogota` y formato `es-CO`.
- El cliente habla con `/api/v1` en el mismo origen (proxy de Vite en desarrollo, Nginx en Docker). El access token vive en memoria; el refresh en cookie `httpOnly`.
- Estados obligatorios en cada pantalla: carga, vacío, sin resultados, error con reintento y sin permisos. Los botones de solo icono llevan nombre accesible y el foco es visible.

## Consecuencias

- Los diseños no son la verdad completa: se implementan sus tokens y jerarquía, y se añaden los estados y campos que la ERS exige aunque no aparezcan en los PNG.
- La pantalla de usuarios de V0 es funcional; las pantallas de casos, detalle, tablero e informes muestran un estado "disponible en V1/V3" en lugar de datos falsos.
- Ant Design 6 y React 19 se fijan por versión menor para evitar rupturas; Dependabot agrupa actualizaciones menores y parche.
- La accesibilidad se verifica con pruebas manuales de teclado y contraste; no hay auditoría automatizada todavía.
