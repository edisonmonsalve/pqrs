# ADR-027 — Textos oficiales v1 de plantillas, informe mensual XLSX/PDF y visor de correo rediseñado

- **Estado:** implementado (textos v1 para revisión de Discol/Jurídico)
- **Fecha:** 2026-12-15

## Contexto

RF-19 dejó el mecanismo de plantillas sin textos (ADR-011: «los oficiales los define Discol/Jurídico»). RF-28 pide informe mensual por cliente en PDF y Excel sin formato exigido; hoy solo había CSV. Y el visor de correo, pieza central del detalle, se sentía básico frente al resto de la plataforma (banda simple, texto sin formato de lectura, adjuntos como enlaces sueltos).

## Decisión

1. **Textos corporativos v1 sembrados** (`seed.ts`, idempotentes por nombre): acuse de recibo genérico y una respuesta por tipo (PET, QUE, REC, SUG, DEN) con voz institucional Discol S.A.S., variables reales del caso (`{{radicado}}`, `{{nombre}}`, `{{cliente}}`, `{{tipo}}`, `{{asunto}}`, `{{fecha}}`, `{{fechaLimite}}`) y marcadores `[[...]]` para el contenido operativo que cada auxiliar completa. Sin datos inventados (sin teléfonos, direcciones ni NIT): la firma es genérica «Equipo de Gestión de PQR — Discol S.A.S.». Operación los ajusta desde Administración → Catálogos → Plantillas; la semilla no pisa ediciones (omite nombres existentes).
2. **Informe mensual nativo XLSX** (`GET /api/v1/reports/monthly.xlsx`): libro con hojas Resumen (KPIs del período + foto actual con la definición de cada indicador al pie), Por cliente, Por tipo, Por estado y Serie diaria; cabeceras Aqua Ink (`#0F766E`), título/subtítulo con período, filtros y paneles congelados. Se genera con `exceljs` desde el mismo resumen que alimenta tablero/informes (una sola fuente de cálculo). Se conservan las exportaciones CSV por tabla.
3. **PDF vía impresión del informe**: botón «Imprimir / PDF» con `@media print` que oculta navegación/filtros/botones y muestra una cabecera corporativa (empresa, período, fecha de generación) con las tarjetas/tablas en claro y el encabezado de tabla en verde institucional. Cero dependencias nuevas para PDF.
4. **Visor de correo rediseñado** (sin tocar la lógica de carga/saneado/iframe sandbox):
   - Cabecera tipo cliente de correo: avatar con iniciales, nombre/dirección del remitente, etiqueta Entrante/Enviada y fecha destacada.
   - Metadatos en lista compacta (Para/Cc/fechas/Message-ID mono) en vez de la tabla bordeada.
   - Pestañas con icono; texto plano en contenedor legible (14.5px/1.7, scroll acotado) con botón **Copiar texto**.
   - HTML en marco con barra «Vista previa HTML · contenido externo aislado» y alto 480.
   - Adjuntos como filas con icono, nombre, tamaño y botón de descarga, bajo título «Adjuntos (n)».

## Alternativas descartadas

- **Generar PDF en servidor (pdfkit/puppeteer):** dependencia pesada o navegador headless para un informe tabular que el navegador ya imprime bien; la vía print conserva tipografía del sistema.
- **Editar los textos desde el seed en cada despliegue:** la semilla omite nombres existentes precisamente para no pisar ajustes de operación en Administración.
- **Reescribir el visor con un render propio de HTML:** se mantiene el iframe `sandbox` + DOMPurify + blobs autenticados (ADR-009); el rediseño es de presentación, no de seguridad.
- **Incluir datos de contacto inventados en la firma:** una plantilla oficial con teléfono/dirección falsos es peor que una firma genérica; se completa cuando Discol entregue los datos.

## Consecuencias

- Los seis textos quedan disponibles de inmediato en el selector de respuestas y se pueden ajustar sin código; son v1 para revisión jurídica, no textos «aprobados» en silencio.
- El informe mensual ya tiene salida ejecutiva (XLSX editable con formato + PDF por impresión) sin esperar el formato oficial definitivo; al definirlo, se ajustan hojas/columnas en un solo método (`toMonthlyWorkbook`).
- El visor se lee como correo (no como tabla de datos), coherente con el resto de la experiencia Aqua Ink.

## Verificación (2026-12-15)

- Seed ejecutado en vivo: 6 plantillas creadas (acuse + 5 por tipo), idempotente por nombre.
- XLSX: prueba de servicio que abre el libro generado (hojas, título Discol y valores correctos) y de API (200, content-type spreadsheet y disposición `informe-discol_<desde>_<hasta>.xlsx`); en vivo, archivo válido PK de ~12 KB descargado por HTTP.
- Suite completa en verde (29 shared + 127 server) y build de producción correcto.
