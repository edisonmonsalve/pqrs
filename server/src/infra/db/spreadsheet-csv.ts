import type { CaseStatus } from '@pqr/shared';

// Lectura y mapeo provisional de la hoja histórica de cálculo (RF-32, IMP-05).
// Discol aún debe entregar la hoja real: el formato esperado se documenta en
// docs/adr/0016-migracion-historico-hoja-calculo.md y cualquier desviación se
// reporta en el dry-run fila a fila. Se acepta CSV (Excel guarda como
// CSV UTF-8) con encabezados en español, sin importar acentos/mayúsculas.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r') {
      // Se espera '\n' a continuación; se ignora el '\r'.
      continue;
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    throw new Error('CSV inválido: comilla sin cerrar');
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function normalizeHeader(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Convierte las filas CSV en objetos por encabezado normalizado (fila 1 = encabezados). */
export function rowsToRecords(rows: string[][]): Array<Record<string, string>> {
  if (rows.length === 0) return [];
  const headers = (rows[0] ?? []).map(normalizeHeader);
  return rows.slice(1).map((row) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (row[index] ?? '').trim();
    });
    return record;
  });
}

export function pick(record: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const value = record[normalizeHeader(alias)]?.trim();
    if (value) return value;
  }
  return '';
}

/**
 * Fechas de la hoja: AAAA-MM-DD, DD/MM/YYYY (o DD-MM-AAAA) y variantes con
 * hora ISO. Sin hora se usa medianoche UTC; la fecha histórica es de
 * referencia operativa, no el instante exacto del correo.
 */
export function parseSpreadsheetDate(raw: string): Date | null {
  const value = raw.trim();
  if (!value) return null;

  const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) {
    const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const dmy = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return date;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const STATUS_MAP = new Map<string, CaseStatus>([
  ['radicada', 'RADICADA'],
  ['radicado', 'RADICADA'],
  ['asignada', 'ASIGNADA'],
  ['asignado', 'ASIGNADA'],
  ['en gestion', 'EN_GESTION'],
  ['gestion', 'EN_GESTION'],
  ['en proceso', 'EN_GESTION'],
  ['respondida', 'RESPONDIDA'],
  ['respondido', 'RESPONDIDA'],
  ['cerrada', 'CERRADA'],
  ['cerrado', 'CERRADA'],
  ['reabierta', 'REABIERTA'],
  ['reabierto', 'REABIERTA'],
]);

export function mapSpreadsheetStatus(raw: string): { status: CaseStatus; known: boolean } {
  const normalized = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');

  if (!normalized) return { status: 'RADICADA', known: true };
  const mapped = STATUS_MAP.get(normalized);
  if (mapped) return { status: mapped, known: true };
  return { status: 'RADICADA', known: false };
}

export function normalizeCatalogKey(raw: string): string {
  return raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}
