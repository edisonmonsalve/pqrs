# ADR-019 — Parámetros de clasificación automática editables desde la interfaz

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

La clasificación automática (RF-07, ADR-014) tenía sus reglas **en código**: marcas/dominios por cliente, léxico fuerte/medio por tipo, pesos de cada señal y umbrales vivían en `case-classifier.ts`. Ajustar una palabra («cobro» dejó de bastar, aparece «reiterado» para quejas) exigía cambiar código y desplegar. La operación necesita ver y tocar esos parámetros desde la interfaz, asistida (con vista previa) o manualmente, sin tocar el caso ya radicado.

## Decisión

1. **Contrato compartido** `shared/src/classification.ts`: `classificationParamsSchema` (umbrales 1–20, pesos 0–20, marcas con código normalizado en mayúsculas y dominios validados, léxico por tipo acotado) y `DEFAULT_CLASSIFICATION_PARAMS`, que reproduce exactamente las reglas calibradas de ADR-014.
2. **Persistencia en `settings`** con clave `classification_params` (tabla existente clave/JSON): sin fila o con JSON inválido se usan los defectos; nunca se rompe la ingesta ni el detalle por un parámetro corrupto. `updated_by_id` guarda quién lo cambió.
3. **API** bajo `/cases/classification-params` con el permiso nuevo `admin:classification` (el Administrador lo recibe por ser `PERMISSIONS` completo):
   - `GET` devuelve los parámetros vigentes (o los defectos).
   - `PUT` valida forma (Zod) y existencia de cada código de cliente/tipo en el catálogo (`404` si no existe), audita antes/después (`CLASSIFICATION_PARAMS_UPDATED`) y devuelve lo guardado.
   - `POST .../preview` sugiere con unos parámetros **sin guardarlos**, para el editor asistido.
4. **Consumo:** `suggestClassification(input, params)` es puro; la ingesta carga los parámetros vigentes vía proveedor y el detalle los usa para su `classificationSuggestion`. El clasificador en sí no cambió de semántica: mismos pesos/umbrales por defecto, empates y exclusiones de boilerplate.
5. **Interfaz** en Administración → Catálogos → «Clasificación automática»: umbrales/pesos numéricos, interruptor de la señal de formulario, lista editable de marcas (código/marca/dominios) y léxico por tipo (fuertes/medias, una por línea), con botones de guardar, restablecer defectos (con confirmación) y **vista previa asistida** (asunto/cuerpo/remitente/formulario → cliente/tipo sugeridos con sus señales) usando los valores del formulario aunque no se hayan guardado.
6. **Cambios solo hacia adelante:** rigen para correos nuevos y para la sugerencia visible; los casos ya clasificados no se reclasifican.

Mejoras acompanantes del mismo ciclo (drawer del caso): campo CC visible al responder (el esquema ya lo soportaba), motivo opcional visible al asignar, y **motivo obligatorio para reabrir** (mínimo 3 caracteres, validado en esquema Zod, en el servicio y en la UI).

## Alternativas descartadas

- **Parámetros en variables de entorno:** exigirían reinicio y edición de `.env` por ajuste, sin auditoría ni vista previa.
- **Tabla propia por regla:** normalización prematura para un conjunto pequeño y cohesionado; `settings` JSON ya es el patrón de configuración (`internal_goal_days`, etcétera).
- **Permiso reutilizado (`admin:clients`):** mezclaría la edición del catálogo con la del algoritmo; el permiso dedicado permite delegar el ajuste fino sin dar de alta clientes.
- **Vista previa solo en cliente (reimplementar reglas en TS del navegador):** duplicaría la lógica y divergiría del servidor; el preview reutiliza el mismo `suggestClassification`.

## Consecuencias

- Operación puede afinar el léxico (p. ej. agregar «reiterado» a QUEJA) desde la pantalla, ver el efecto en la vista previa y guardar con auditoría completa, sin despliegue.
- La señal de formulario sigue sumando al código `ACU` (es el formato de Acuacar verificado en RF-03); si existiera otro formulario, habría que parametrizar ese destino.
- El riesgo pasa a ser de contenido editable: un umbral en 1 clasificaría casi todo. La UI muestra los rangos y la vista previa hace visible ese efecto antes de guardar.

## Verificación (2026-12-15)

- Contrato: normalización de códigos/marcas/dominios, rechazo de dominios inválidos, listas vacías y umbrales fuera de rango; preview válido.
- Servicio: guardar con validación contra catálogo (404 sin escribir si el código no existe), auditoría antes/después, persistencia y lectura con defectos de respaldo; preview con palabra agregada al léxico.
- API: `403` sin `admin:classification`; en vivo, GET devuelve defectos (ACU/SUR, umbrales 4/3), preview de «Queja por el servicio» desde `acuacar.com` sugiere ACU/QUE con señales, PUT guarda `clientMinScore=5` y se restaura a 4.
- Suite completa en verde (29 shared + 117 server); la reapertura sin motivo ahora devuelve `400` en servicio y esquema.
