# ADR-029 — Imágenes del HTML del correo visibles en el visor

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

En la pestaña HTML del visor (ADR-028) muchas imágenes se veían rotas aunque el correo sí las traía: los remitentes modernos usan carga diferida (`data-src` con `src` vacío o un píxel GIF 1×1 de placeholder), URLs relativas al protocolo (`//host/img`) que el iframe aislado no resuelve, y referencias `cid:` que no corresponden a ninguna parte MIME del mensaje. El resultado era el icono de imagen rota sin explicación.

## Decisión

`prepareEmailHtmlImages` (en `@pqr/shared`, junto al separador de pie de ADR-028) transforma el HTML **ya saneado** y **antes** de resolver los blobs internos autenticados, etiqueta por etiqueta `<img>`:

1. Si el `src` está vacío o es un píxel placeholder (`data:image/gif` diminuto), promueve `data-src`, `data-original` o `data-lazy-src`.
2. Convierte `src="//host/…"` a `https://host/…`.
3. Si el `src` final es un `cid:` sin resolver, asegura un `alt` visible («Imagen no disponible en el correo») en vez del icono roto.
4. No toca URLs reales ni las internas `assets.pqr.invalid/<id>` (se resuelven después con blobs autenticados, ADR-009) ni `blob:`.

El estilo base inyectado suma `border-radius` a las imágenes. El iframe sigue `sandbox` sin scripts ni origen: la preparación es de marcado, no ejecuta nada del remitente.

## Alternativas descartadas

- **Ejecutar el HTML en un iframe con scripts para que el lazy-load del remitente funcione:** reintroduce exactamente el riesgo que ADR-009 eliminó (HTML de terceros ejecutándose en la plataforma).
- **Reescribir el HTML guardado en disco:** las reglas de presentación pertenecen a la vista; el archivo histórico no se toca y la mejora aplica también a correos viejos.
- **Ocultar las imágenes sin resolver:** un `alt` honesto es mejor que un hueco silencioso en un correo que puede ser evidencia.

## Consecuencias

- Las imágenes diferidas y de protocolo relativo se ven sin depender del JavaScript del remitente.
- Los `cid:` huérfanos (26 referencias históricas conocidas en un correo) se seguirán sin ver —no existe la parte MIME—, pero ahora se explican con texto alternativo.
- Queda fuera, a propósito, la ampliación con clic dentro del iframe (imposible sin scripts en el sandbox); las imágenes **adjuntas** sí tienen preview a pantalla completa desde la lista de adjuntos (ADR-028).

## Verificación (2026-12-15)

- Pruebas: promoción desde `data-src`/`data-original` con `src` vacío o píxel, `//` → `https://`, `cid:` con alt visible, y URLs reales/internas intactas.
- Suite completa en verde (33 shared + 128 server) y build correcto.
