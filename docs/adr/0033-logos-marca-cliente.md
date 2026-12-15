# ADR-033 — Logos oficiales de Acuacar y Surtigas en `client/public/brands`

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

ADR-032 introdujo pictogramas propios por cliente (gota/flama) para no versionar marcas de terceros sin activos. Discol entregó los logos oficiales y estaban sueltos en la raíz del repo (`acuacar-logo.jpg`, `surtigas-logo.png`), sin versionar y sin carpeta definida.

## Decisión

1. **Ubicación:** `client/public/brands/acuacar-logo.jpg` y `client/public/brands/surtigas-logo.png`. En `public/` Vite los sirve tal cual en dev (`/brands/...`) y los copia al build de producción. Son archivos binarios versionados (~13–15 KB c/u).
2. **Uso con resorte:** `ClientBrand` y el avatar del visor muestran el logo en tile blanco redondeado; si la imagen falla (404/red), se cae al pictograma de ADR-032 sin romper el layout. El tile blanco es intencional: ambos logos están compuestos para fondo claro.
3. El logo de Acuacar es el de «Aguas de Cartagena» (su marca operativa) y el de Surtigas su banner azul; el contenedor usa `object-fit: contain` para no deformarlos.

## Consecuencias

- La tarjeta de caso y la cabecera del visor muestran la marca real del cliente con reconocimiento inmediato.
- Si Discol entrega versiones SVG/transparencia mejores, basta reemplazar el archivo en la misma ruta.

## Verificación (2026-12-15)

- Dev server sirve ambos archivos (200, tipos correctos) y el build de producción los incluye en `dist/brands/`.
- Suite y build en verde; lint/formato sin observaciones.
- El watermark de la tarjeta usa la imagen oficial centrada sobre el área principal (42% horizontal, centrada vertical, rotación −8°), detrás del contenido (z-index 0), para alinearlo con el logo del chip sin competir con la columna de vencimiento.
