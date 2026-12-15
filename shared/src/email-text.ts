// Utilidades de presentación del correo en el visor (ADR-028): separan el
// pie habitual del remitente (avisos de confidencialidad, invitaciones a no
// imprimir, cierres corporativos) del cuerpo principal, para mostrarlo como
// «información adicional» colapsable en vez de mezclarlo con el mensaje.

const FOOTER_MARKERS = [
  'antes de imprimir',
  'please consider the environment',
  'avant de contribuer',
  'uso del correo',
  'usage du courrier',
  'internet mail use',
  'aviso de confidencialidad',
  'confidentiality notice',
  'este mensaje es confidencial',
  'this message is confidential',
  'la informacion contenida en este correo',
  'la informacion contenida en este mensaje',
  'the information in this e-mail',
  'the information in this email',
  'si usted ha recibido este mensaje por error',
  'if you have received this e-mail in error',
  'if you have received this email in error',
  '-----mensaje original-----',
  '-----original message-----',
  '-----mensaje reenviado-----',
  '-----forwarded message-----',
] as const;

function normalizeLine(line: string): string {
  return line.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function isFooterStart(line: string): boolean {
  const normalized = normalizeLine(line);
  if (/^-{5,}$/.test(normalized)) return true;
  return FOOTER_MARKERS.some(
    (marker) => normalized.startsWith(marker) || normalized.includes(marker),
  );
}

/** ¿El texto (inicio de un bloque) abre el pie corporativo del remitente? */
export function startsWithEmailFooterMarker(text: string): boolean {
  const normalized = normalizeLine(text.slice(0, 80));
  if (/^-{5,}$/.test(normalized)) return true;
  return FOOTER_MARKERS.some((marker) => normalized.startsWith(marker));
}

export interface SplitEmailFooterResult {
  body: string;
  footer: string | null;
}

function isPixelPlaceholder(src: string): boolean {
  const trimmed = src.trim();
  return /^data:image\/gif;base64,/i.test(trimmed) && trimmed.length < 120;
}

function readAttr(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return match ? match[1]! : null;
}

function writeAttr(tag: string, name: string, value: string): string {
  const pattern = new RegExp(`(\\s)${name}\\s*=\\s*"[^"]*"`, 'i');
  if (pattern.test(tag)) {
    return tag.replace(pattern, `$1${name}="${value}"`);
  }
  return tag.replace(/<img\b/i, `<img ${name}="${value}"`);
}

/**
 * Deja las imágenes del HTML listas para visualizarse en el iframe aislado
 * (ADR-028/029): promueve `data-src`/`data-original`/`data-lazy-src` cuando
 * el `src` está vacío o es un píxel placeholder, convierte URLs `//` a
 * `https://`, y marca los `cid:` no resueltos con texto alternativo visible
 * en vez del icono de imagen rota. No toca URLs `assets.pqr.invalid` ni
 * `blob:` (se resuelven después, en el cliente).
 */
export function prepareEmailHtmlImages(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const escapeValue = (value: string) => value.replace(/"/g, '&quot;');
    let src = readAttr(tag, 'src') ?? '';

    if (!src.trim() || isPixelPlaceholder(src)) {
      const lazy =
        readAttr(tag, 'data-src') ??
        readAttr(tag, 'data-original') ??
        readAttr(tag, 'data-lazy-src') ??
        '';
      if (lazy.trim()) src = lazy.trim();
    }

    if (src.startsWith('//')) {
      src = `https:${src}`;
    }

    let result = tag;
    if (src && src !== (readAttr(tag, 'src') ?? '')) {
      result = writeAttr(result, 'src', escapeValue(src));
    }

    if (src.startsWith('cid:') && !readAttr(result, 'alt')) {
      result = writeAttr(result, 'alt', 'Imagen no disponible en el correo');
    }

    return result;
  });
}

/**
 * Divide el texto plano en cuerpo principal y pie del remitente. Busca el
 * primer marcador (separador de guiones o frase de cierre corporativo) desde
 * el primer tercio del mensaje, para no cortar saludos ni citas tempranas. Sin
 * marcador devuelve todo como cuerpo.
 */
export function splitEmailFooter(bodyText: string): SplitEmailFooterResult {
  const lines = bodyText.split('\n');
  const searchFrom = Math.floor(lines.length / 3);

  for (let index = searchFrom; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (!line.trim()) continue;
    if (isFooterStart(line)) {
      const footer = lines.slice(index).join('\n').trim();
      if (!footer) break;
      return {
        body: lines.slice(0, index).join('\n').trimEnd(),
        footer,
      };
    }
  }

  return { body: bodyText, footer: null };
}
