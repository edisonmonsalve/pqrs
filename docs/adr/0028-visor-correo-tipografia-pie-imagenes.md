# ADR-028 — Visor de correo: tipografía de correo, pie corporativo separado e imágenes de adjuntos

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

El visor rediseñado (ADR-027) había mejorado la estructura, pero el **contenido** del correo se seguía leyendo «con la ropa del tema oscuro»: el HTML heredaba proporciones/fuentes del sistema en vez de las del envío original. Además, los pies corporativos habituales (avisos de confidencialidad tipo Veolia en tres idiomas, «antes de imprimir…», separadores) quedaban mezclados con el cuerpo, y las imágenes adjuntas solo eran enlaces de descarga sin vista previa.

## Decisión

1. **Tipografía de correo real en ambas vistas:**
   - Texto plano con pila de fuentes tipo cliente de correo (`Arial/Helvetica/Segoe UI`), 14.5px/1.7 en contenedor legible.
   - HTML con un `<style>` base **inyectado por el visor tras el saneado** (DOMPurify no lo toca porque se agrega al componer `srcDoc`): fondo blanco, Arial 15px/1.65, imágenes `max-width:100%`, tablas colapsadas, citas con borde aqua. El iframe sigue `sandbox` sin scripts ni mismo origen.
2. **Pie del remitente como «información adicional»:** `splitEmailFooter` (en `@pqr/shared`, con pruebas) divide el texto plano al primer marcador corporativo desde el primer tercio del mensaje: separadores de guiones, «antes de imprimir», «please consider the environment», «aviso de confidencialidad», «uso del correo…», «Mensaje original» citado, etc. (normalizado sin acentos/mayúsculas). El cuerpo se lee limpio y el pie va en un colapsable muted «Información adicional del remitente». Sin marcador, no cambia nada. El ejemplo Veolia trilingüe del pedido quedó cubierto por las pruebas.
3. **Imágenes de adjuntos con miniatura y preview:** los adjuntos `image/*` muestran miniatura autenticada (blob → object URL, mismo mecanismo que las imágenes inline de ADR-009) y el clic abre el preview de AntD (ampliación a pantalla, navegación entre imágenes del grupo vía contexto del modal). Los no-imagen conservan la fila con icono de clip y descarga. Las miniaturas se revokan al desmontar.

## Alternativas descartadas

- **Forzar Inter también dentro del correo:** bonita pero ajena: el remitente compuso para Arial/Verdana y tablas de ese ancho; respetar su tipografía es más fiel y legible.
- **Ocultar el pie siempre:** el disclaimer es información legal del envío; se separa y se pliega, no se borra.
- **Thumbnails servidas por URL pública:** reintroduciría exponer archivos sin auth (ADR-009 lo evitó); se reutiliza la descarga autenticada por blob.

## Consecuencias

- El correo se lee como correo: cuerpo tipográfico fiel, pie corporativo a un clic, imágenes visibles sin descargar.
- `splitEmailFooter` es heurístico por diseño: un marcador temprano legítimo del cuerpo podría plegarse de más; se mitiga buscando solo desde el primer tercio y con frases de cierre corporativo muy específicas.
- Sin cambios de API ni de almacenamiento: todo es presentación sobre datos ya disponibles (`bodyText`, adjuntos autenticados).

## Verificación (2026-12-15)

- Pruebas del separador: pie Veolia tras separador de guiones (cuerpo intacto), marcadores en inglés sin acentos, sin pie → todo cuerpo, marcador temprano en la primera línea → no corta.
- Suite completa en verde (33 shared + 128 server); el dev server sirve el visor actualizado.
