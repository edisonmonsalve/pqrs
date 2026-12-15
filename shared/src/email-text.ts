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

export interface SplitEmailFooterResult {
  body: string;
  footer: string | null;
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
