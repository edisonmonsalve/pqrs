import {
  MAIL_FIELD_KEYS,
  missingMailFieldKeys,
  type MailFieldKey,
  type StoredMailFields,
} from '@pqr/shared';

// Extractor de campos etiquetados del cuerpo del correo (RF-03).
//
// Formato de referencia (Acuacar, verificado contra el corpus histórico
// local): una tabla de dos columnas «etiqueta | valor» con las filas
// Póliza, Nombre completo, Cedula, Correo Electrónico, Teléfono de contacto
// (celular y/o fijo), Dirección y Descripción solicitud del usuario. El
// correo de Surtigas tiene un formato distinto aún no analizado: si no hay
// filas/etiquetas conocidas, la extracción queda vacía y el caso se clasifica
// manualmente como hasta hoy. La estrategia es HTML primero (filas de tabla)
// y texto plano como respaldo (líneas «Etiqueta: valor» o etiqueta seguida
// del valor en las líneas siguientes).

export type MailFieldsExtraction = StoredMailFields;

const EMPTY_FIELDS: StoredMailFields = {
  poliza: null,
  documento: null,
  nombre: null,
  correo: null,
  direccion: null,
  telefono: null,
  descripcion: null,
};

const FIELD_MAX_LENGTH: Record<MailFieldKey, number> = {
  poliza: 64,
  documento: 32,
  nombre: 160,
  correo: 254,
  direccion: 255,
  telefono: 32,
  descripcion: 2000,
};

// Etiquetas normalizadas (sin acentos, minúsculas) → campo.
const LABEL_TO_FIELD = new Map<string, MailFieldKey>([
  ['poliza', 'poliza'],
  ['numero de poliza', 'poliza'],
  ['n de poliza', 'poliza'],
  ['no de poliza', 'poliza'],

  ['cedula', 'documento'],
  ['documento', 'documento'],
  ['documento de identidad', 'documento'],
  ['identificacion', 'documento'],

  ['nombre completo', 'nombre'],
  ['nombre', 'nombre'],
  ['nombres', 'nombre'],

  ['correo electronico', 'correo'],
  ['correo', 'correo'],
  ['email', 'correo'],
  ['e mail', 'correo'],

  ['direccion', 'direccion'],
  ['direccion de residencia', 'direccion'],
  ['direccion de correspondencia', 'direccion'],

  ['telefono de contacto (celular y/o fijo)', 'telefono'],
  ['telefono de contacto', 'telefono'],
  ['telefono celular', 'telefono'],
  ['telefono', 'telefono'],
  ['celular', 'telefono'],
  ['tel', 'telefono'],

  ['descripcion solicitud del usuario', 'descripcion'],
  ['descripcion solicitud', 'descripcion'],
  ['descripcion de la solicitud', 'descripcion'],
  ['descripcion', 'descripcion'],
]);

function normalizeLabel(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[:.\s]+$/g, '')
    .trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) =>
      String.fromCharCode(parseInt(code, 16)),
    );
}

function cellText(htmlFragment: string): string {
  return decodeEntities(htmlFragment.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanValue(field: MailFieldKey, raw: string): string | null {
  const value = raw.replace(/\s+/g, ' ').trim();
  if (!value) return null;
  return value.slice(0, FIELD_MAX_LENGTH[field]);
}

function setField(fields: StoredMailFields, field: MailFieldKey, value: string | null): void {
  if (fields[field] !== null) return; // La primera aparición con valor manda.
  const cleaned = cleanValue(field, value ?? '');
  if (cleaned) fields[field] = cleaned;
}

export function extractMailFieldsFromHtml(html: string | null): StoredMailFields {
  const fields: StoredMailFields = { ...EMPTY_FIELDS };
  if (!html) return fields;

  for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      cellText(cell[1] ?? ''),
    );
    if (cells.length < 2) continue;

    const field = LABEL_TO_FIELD.get(normalizeLabel(cells[0] ?? ''));
    if (!field) continue;

    // «Etiqueta | valor» o «Etiqueta | : | valor».
    const value = cells
      .slice(1)
      .filter((cell) => cell !== ':' && cell !== '-')
      .join(' ')
      .trim();
    setField(fields, field, value);
  }

  return fields;
}

const TEXT_STOP_PREFIXES = [
  'enviado el',
  'de:',
  'para:',
  'asunto:',
  'fecha:',
  '-----',
  'aviso de confidencialidad',
  'confidentiality notice',
];

function isSeparatorLine(line: string): boolean {
  return /^[:\-–—|.\s]*$/.test(line);
}

export function extractMailFieldsFromText(text: string | null): StoredMailFields {
  const fields: StoredMailFields = { ...EMPTY_FIELDS };
  if (!text) return fields;

  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+$/g, ''));

  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trim();
    if (!line) continue;

    const colonAt = line.indexOf(':');
    const labelPart = colonAt >= 0 ? line.slice(0, colonAt) : line;
    const field = LABEL_TO_FIELD.get(normalizeLabel(labelPart));
    if (!field || fields[field] !== null) continue;

    // Mismo renglón: «Etiqueta: valor». El valor en línea solo se acepta si
    // la etiqueta ocupa casi todo el prefijo (evita «nota: ...» genéricas).
    const inlineValue = colonAt >= 0 ? line.slice(colonAt + 1).trim() : '';
    if (inlineValue) {
      setField(fields, field, inlineValue);
      continue;
    }

    // Etiqueta sola: el valor viene en las líneas siguientes, hasta la
    // próxima etiqueta conocida o una marca de fin (cabecera reenviada,
    // aviso legal). Se omiten vacías y separadores entre fragmentos.
    const parts: string[] = [];
    let blankRun = 0;
    for (let next = index + 1; next < lines.length; next += 1) {
      const candidate = (lines[next] ?? '').trim();
      if (!candidate) {
        blankRun += 1;
        if (parts.length > 0 && blankRun >= 2) break;
        continue;
      }
      if (isSeparatorLine(candidate)) continue;

      const candidateColon = candidate.indexOf(':');
      const candidateLabel = candidateColon >= 0 ? candidate.slice(0, candidateColon) : candidate;
      if (LABEL_TO_FIELD.has(normalizeLabel(candidateLabel))) break;

      const normalizedCandidate = normalizeLabel(candidate).toLowerCase();
      if (TEXT_STOP_PREFIXES.some((prefix) => normalizedCandidate.startsWith(prefix))) break;

      blankRun = 0;
      parts.push(candidate);
    }

    if (parts.length > 0) {
      setField(fields, field, parts.join(' '));
    }
  }

  return fields;
}

export interface MailFieldsInput {
  text: string | null;
  html: string | null;
}

/**
 * Extrae los campos etiquetados de un correo (RF-03): primero la tabla HTML
 * y, para los campos que falten, el texto plano. Devuelve también los campos
 * faltantes según MAIL_FIELD_KEYS.
 */
export function extractMailFields(input: MailFieldsInput): {
  fields: StoredMailFields;
  missingFields: MailFieldKey[];
  hasAny: boolean;
} {
  const fromHtml = extractMailFieldsFromHtml(input.html);
  const fromText = extractMailFieldsFromText(input.text);
  const fields: StoredMailFields = { ...EMPTY_FIELDS };

  for (const key of MAIL_FIELD_KEYS) {
    fields[key] = fromHtml[key] ?? fromText[key];
  }

  const missingFields = missingMailFieldKeys(fields);
  return { fields, missingFields, hasAny: missingFields.length < MAIL_FIELD_KEYS.length };
}
