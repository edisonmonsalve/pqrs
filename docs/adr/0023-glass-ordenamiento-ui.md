# ADR-023 — Glass en navegación/selects, titulares Archivo y ordenamiento de listados

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Tres pedidos de UI/UX del ciclo de mejora continua:

1. La navegación flotante y los desplegables (select) deben sentirse de la misma paleta Aqua Ink pero con **transparencia y blur** visibles (glass). La regla base ya traía `backdrop-filter`, pero el override final de la paleta lo tapaba con fondo casi opaco (0.9) y los desplegables de AntD no tenían estilo propio.
2. Los **titulares en Archivo** deben cubrir también los títulos de componentes (modales, cajones, cabeceras de tarjeta y títulos de estadística), que en AntD son `div`, no etiquetas `h*`.
3. **Ordenamiento**: en las tablas poder ordenar, y en los casos poder ver los **más recientes** primero (el orden histórico era por vencimiento).

## Decisión

1. **Glass al final de la cascada** (`global.css`, sección «Glass Aqua Ink»): `.float-nav` con fondo `rgba(6,32,38,0.72)`, `backdrop-filter: blur(18px) saturate(1.5)` (con prefijo `-webkit-`), borde aqua translúcido y sombra suave. Los desplegables `.ant-select-dropdown` y `.ant-dropdown .ant-dropdown-menu` comparten el tratamiento (0.88/0.92 de alfa, blur 16px, radio 12px, borde y sombra), con estados hover/seleccionado en la misma paleta. Al estar al final del archivo, manda sobre los overrides previos sin reescribirlos.
2. **Archivo en titulares de componentes:** regla para `.ant-modal-title`, `.ant-drawer-title`, `.ant-card-head-title`, `.ant-statistic-title` y `th` de tabla, complementando la regla existente de `h1–h6`. El cuerpo sigue en Inter (tokens AntD sin cambios).
3. **Ordenamiento en casos (servidor):** `sort=deadline|recent|oldest` en el listado; el **defecto pasa a `recent`** (recepción descendente, desempate por id). La bandeja muestra el selector «Más recientes / Vencimiento / Más antiguos» sincronizado en la URL (solo se escribe cuando no es el defecto). El subtítulo ya no promete un orden fijo.
4. **Ordenamiento en tablas:**
   - Usuarios y Auditoría (paginadas en servidor): parámetro `sortBy`/`order` (usuarios: nombre, creado, último acceso) y `order` (auditoría: fecha asc/desc), con selector visible en cada pantalla. Nada de sorter cliente sobre una sola página (engañoso).
   - Informes y carga por responsable (datos completos en memoria): `sorter` de AntD en las columnas numéricas; cumplimiento/tiempo medio nulos ordenan como −1.

## Alternativas descartadas

- **Default de casos por vencimiento:** era el diseño original (urgencia primero), pero la operación pidió ver lo más reciente primero; queda a un clic en el selector y el defecto es un parámetro del servicio (`sort ?? 'recent'`).
- **Sorter cliente en tablas paginadas:** ordenaría solo la página visible y mentiría sobre el conjunto; por eso usuarios/auditoría ordenan en servidor.
- **Tema glass global (modales/cajones translúcidos):** el foco pedido fue float + select; extender el blur a todo contenedor grande degradaría legibilidad de formularios largos. Queda como evolución posible.

## Consecuencias

- La navegación flotante deja translucir el contenido al hacer scroll con blur saturado, y los selects se sienten del mismo material.
- Los títulos de modales/cajones/tarjetas comparten la voz Archivo con los `h*`.
- La bandeja abre en «más recientes»; quien trabaje por vencimientos lo cambia una vez y la URL lo recuerda mientras dure la vista.

## Verificación (2026-12-15)

- Suite completa en verde (29 shared + 121 server), con prueba de orden por defecto/deadline/oldest en el servicio de casos.
- En vivo: `sort=recent` y el defecto coinciden (primero 2026-12-15), `sort=oldest` invierte (primero 2025-12-31), usuarios ordenan por nombre y auditoría asc/desc invierte el primer evento.
- Build de producción correcto; el CSS glass es aditivo al final de la cascada (sin tocar los overrides de paleta previos).
