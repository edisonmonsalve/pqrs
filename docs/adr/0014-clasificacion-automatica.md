# ADR-014 — Clasificación automática conservadora al ingerir (RF-07)

- **Estado:** implementado (reglas calibradas contra el corpus local; revisión con Discol pendiente)
- **Fecha:** 2026-12-15

## Contexto

RF-07 manda a «por clasificar» los casos sin cliente o tipo identificado. Hasta hoy **todo** correo ingerido quedaba pendiente de clasificación manual (en la base histórica local: 412/413 casos), aunque la mayoría trae señales evidentes: el formulario etiquetado de Acuacar (RF-03), el dominio del remitente o la palabra explícita del tipo («petición», «queja», «reclamo») en el asunto.

Un clasificador agresivo sería peor que ninguno: del análisis del corpus (solo conteos, sin valores) salió que «solicitud» e «información» aparecen en 313/375 de 413 correos por la plantilla del formulario, y que «queja/denuncia/sugerencia» casi nunca se escriben literalmente. Clasificar tipos por esas palabras genéricas etiquetaría todo como petición.

## Decisión

1. **Sugerencia pura y separada de la aplicación.** `suggestClassification` (`server/src/modules/cases/case-classifier.ts`) recibe asunto, cuerpo (texto + HTML depurado), remitente, buzón destino y campos RF-03, y devuelve `{ clientCode, pqrTypeCode, signals }` con cada campo nulo si no hubo señal suficiente. No toca base de datos.
2. **Cliente por señales fuertes y sin empate** (umbral 4, ganador estricto):
   - dominio del remitente de la marca (`acuacar.com` → ACU, `surtigas.com/co` → SUR): +4;
   - buzón destino que contiene la marca: +3;
   - formulario etiquetado con póliza (es el formato de Acuacar): +4 a ACU;
   - menciones de la marca en asunto (×2) y cuerpo, con tope +4.
     Una sola mención en el cuerpo nunca basta.
3. **Tipo por palabras explícitas, con boilerplate excluido.** Fuertes (+3 en asunto o cuerpo): PET «petición»; QUE «queja(s)/inconformidad»; REC «reclamo/reclamar»; SUG «sugerencia/sugiero»; DEN «denuncia/denuncio/corrupción/irregularidad/fraude». Medias (+2 asunto, +1 cuerpo): «solicito», «cobro», «mal servicio», «recomiendo», etcétera. Se clasifica solo si el ganador llega a 3 y supera estrictamente al segundo. «Solicitud» e «información» quedan fuera del léxico por ser texto de plantilla.
4. **Aplicación automática solo si hay cliente y tipo.** Tras crear el caso en la ingesta, el servicio invoca `CaseService.classifyAutomatically` con las señales; este resuelve códigos a cliente/tipo **activos** y reutiliza exactamente el mismo camino que la clasificación manual (radicado, plazos SLA/festivos, evento), con actor de sistema (`id/role` nulos) y `classificationOrigin: 'AUTO'` + `signals` en el evento `CLASSIFIED` y en la auditoría `CASE_CLASSIFIED`. Si la aplicación falla (p. ej. duplicado de radicado), la ingesta conserva el caso creado y lo deja pendiente: nunca se revierten archivos ya guardados ni se marca el correo como fallido.
5. **Sugerencia parcial visible y precargada.** El detalle del caso expone `classificationSuggestion` calculada desde el primer correo entrante, aunque falte un campo. La interfaz precarga los selectores de «Clasificar caso» con lo sugerido (una sola vez por caso) y muestra el texto de ayuda; la confirmación sigue siendo manual en ese caso.
6. **Los adjuntos a un hilo no reclasifican.** Solo se intenta al crear el caso; una respuesta posterior no cambia una clasificación ya hecha ni completa una manual pendiente (el detalle sí recalcula la sugerencia desde el primer correo).

## Alternativas descartadas

- **Clasificar solo con cliente (tipo manual):** RF-08 exige radicado por cliente y los plazos dependen del tipo; un caso a medias seguiría necesitando el mismo gesto manual, con el riesgo de radicados sin términos.
- **Modelo ML o servicio externo:** sin corpus etiquetado (la base histórica está casi toda sin clasificar) no hay verdad de terreno para entrenar ni evaluar; las reglas explícitas son auditables señal por señal.
- **Guardar la sugerencia en columnas:** duplicaría estado derivable del correo; se calcula al leer el detalle y en la ingesta se aplica al momento.
- **Umbrales más bajos para cubrir más casos:** el corpus muestra que la cobertura extra provendría de palabras de plantilla («solicitud»), no de intención del peticionario.

## Consecuencias

- Los correos nuevos con formulario Acuacar o remitente corporativo y palabra explícita de tipo nacen clasificados con radicado y plazos; el resto queda en «por clasificar» con la sugerencia precargada en los selectores.
- Cobertura esperada según el corpus: cliente sugerido en la gran mayoría de formularios/dominios corporativos; tipo solo en los que nombran el proceso («petición» en asunto, «reclamo», etcétera). Es deliberadamente conservadora: prioriza no equivocarse a no necesitar revisión.
- Surtigas no tiene datos en el corpus local (4 menciones en 413 casos): sus reglas son simétricas y quedan sin validar hasta tener correos reales de ese cliente.
- Las señales quedan en auditoría/evento para revisar falsos positivos y ajustar el léxico con Discol; cambiar una regla no reclasifica casos ya radicados.

## Verificación (2026-12-15)

- Pruebas unitarias del clasificador (dominios, formulario, menciones y empate de marcas, palabras fuertes/medias, exclusión de «solicitud», cliente+tipo combinados), del servicio (aplicación automática con actor nulo y origen AUTO, idempotencia si ya clasificó, códigos desconocidos sin tocar el caso, sugerencia en detalle) y de la ingesta (llama al clasificador solo con sugerencia completa; un fallo del clasificador no invalida el caso creado).
- API en vivo sobre casos pendientes reales: el detalle sugiere `ACU` por dominio+formulario en los correos del formulario, `PET` cuando el asunto dice «petición», y ningún campo cuando no hay señal — sin modificar ningún caso histórico.
- `lint`, `format:check`, `typecheck`, `build` y `test` en verde (29 shared + 103 server).

## Backfill histórico (2026-12-15)

`npm run db:auto-classify-pending` (dry-run por defecto; `--apply` vía workspace: `npm run db:auto-classify-pending -w @pqr/server -- --apply`) recorre los pendientes, calcula la misma sugerencia que muestra el detalle en orden de recepción y, solo en modo apply, clasifica los de sugerencia completa con el actor de sistema.

Ejecución local: 411 pendientes revisados → 63 con sugerencia completa (48 ACU/PET, 15 ACU/REC) clasificados; 279 con solo cliente sugerido (quedan pendientes con precarga en los selectores) y 69 sin señal. Verificación: segunda pasada en dry-run con 348 pendientes y 0 completas (idempotente); por API, 348 pendientes / 65 clasificados, con evento `CLASSIFIED` de origen `AUTO`, actor nulo y señales registradas. Los radicados siguen el año de recepción de cada caso.
