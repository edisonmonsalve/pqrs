# ADR-030 — Visor de correo: HTML por defecto como el original, sin metadatos técnicos y pie atenuado

- **Estado:** implementado
- **Fecha:** 2026-12-15

## Contexto

Tres ajustes pedidos sobre el visor rediseñado (ADR-027/028):

1. La franja de metadatos mostraba envío, recepción y Message-ID (también «En respuesta a»): información técnica que ocupa espacio y no ayuda a leer el correo. La fecha ya está destacada en la cabecera.
2. La pestaña inicial era el texto plano; el HTML —como viene en el `.eml`, con sus imágenes— es la vista principal que el operador necesita.
3. El pie corporativo del remitente (disclaimers tras separadores o `<br>`) quedaba al mismo peso visual que el cuerpo; debe distinguirse por **opacidad y color**, no solo por colapso en la vista de texto.

## Decisión

1. **Metadatos mínimos:** bajo la cabecera solo quedan «Para» y «Cc». Se eliminan Envío, Recepción, Message-ID y En respuesta a de la presentación (siguen en el `.eml` descargable y en la API, solo que no estorban en la lectura). La fecha visible es la de la cabecera (recepción, o envío si falta).
2. **HTML por defecto, fiel al original:**
   - Pestaña inicial `html` cuando el correo la trae (texto plano a un clic); sin HTML, arranca en texto como hasta hoy.
   - DOMPurify conserva ahora los `<style>` del remitente (`ADD_TAGS: ['style']`): el correo se ve con sus colores/espaciados originales dentro del iframe `sandbox` sin scripts ni origen (el CSS del remitente solo puede pintar dentro de su propio marco aislado, y nuestro estilo base va primero para que el del remitente mande).
   - Se mantienen la preparación de imágenes (ADR-029) y la resolución autenticada de blobs internos; lo «original» se refiere a estructura y estilos, no a ejecutar el HTML del remitente.
3. **Pie atenuado también en HTML:** tras resolver imágenes, se parsea el documento y se marca el primer bloque que abre un pie corporativo (mismo detector `startsWithEmailFooterMarker` de ADR-028, subiendo al contenedor bloque que lo contiene) con `opacity:.55; font-size:.85em; color:#6b7280`. El estilo base inyectado suma la regla `body>hr~*` para los pies separados por `<hr>` a nivel superior. En texto plano se conserva el colapsable «Información adicional del remitente».

## Alternativas descartadas

- **Mostrar los metadatos con un interruptor «ver detalles»:** superficie extra para tres datos que el operador no usa al leer; el `.eml` original conserva todo.
- **Renderizar el HTML sin iframe (inyectado en la página):** rompería el aislamiento de ADR-009 (CSS/HTML del remitente competiría con el tema y podría suplantar la interfaz).
- **Ocultar el pie en HTML:** es información legal del envío; se atenúa para jerarquizar, no se borra.

## Consecuencias

- Abrir un correo muestra directamente el HTML como llegó, con sus imágenes ya preparadas (ADR-029) y su pie discretamente atenuado.
- Si un remitente abusa del CSS dentro de su propio marco, el daño queda confinado al iframe; el resto de la plataforma no se ve afectado.
- El detector de pie es el mismo para texto y HTML, así ambas vistas coinciden en qué es «información adicional».

## Verificación (2026-12-15)

- Pruebas del detector de pie en ES/EN/FR y suite completa en verde (shared + server).
- Build y typecheck de cliente correctos; el dev server sirve el visor actualizado.
