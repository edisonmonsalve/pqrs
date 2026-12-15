import { describe, expect, it } from 'vitest';
import {
  mapSpreadsheetStatus,
  normalizeHeader,
  parseCsv,
  parseSpreadsheetDate,
  pick,
  rowsToRecords,
} from './spreadsheet-csv.js';

describe('spreadsheet CSV import (RF-32)', () => {
  it('parses quoted cells with commas, quotes and newlines', () => {
    const rows = parseCsv(
      'radicado,asunto,descripcion\r\n"ACU-1","Hola, ""mundo""","Línea uno\nLínea dos"\r\nACU-2,Simple,Texto',
    );

    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual(['ACU-1', 'Hola, "mundo"', 'Línea uno\nLínea dos']);
    expect(rows[2]).toEqual(['ACU-2', 'Simple', 'Texto']);
  });

  it('rejects unterminated quotes', () => {
    expect(() => parseCsv('a,b\n"sin cerrar,otra')).toThrow('comilla sin cerrar');
  });

  it('normalizes headers ignoring accents and case', () => {
    expect(normalizeHeader('Fecha de recepción')).toBe('fecha_de_recepcion');
    expect(normalizeHeader('  Correo_Peticionario ')).toBe('correo_peticionario');
  });

  it('maps records with header aliases', () => {
    const records = rowsToRecords(parseCsv('Fecha,Asunto,Correo\n01/02/2026,Mi caso,a@b.co'));

    expect(records).toHaveLength(1);
    expect(pick(records[0]!, ['fecha_recepcion', 'fecha'])).toBe('01/02/2026');
    expect(pick(records[0]!, ['correo_peticionario', 'correo', 'email'])).toBe('a@b.co');
  });

  it('parses ISO and day-first spreadsheet dates', () => {
    expect(parseSpreadsheetDate('2026-01-05')?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
    expect(parseSpreadsheetDate('05/01/2026')?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
    expect(parseSpreadsheetDate('31/02/2026')).toBeNull();
    expect(parseSpreadsheetDate('no-es-fecha')).toBeNull();
    expect(parseSpreadsheetDate('')).toBeNull();
  });

  it('maps Spanish sheet statuses and flags unknown ones', () => {
    expect(mapSpreadsheetStatus('En gestión')).toEqual({ status: 'EN_GESTION', known: true });
    expect(mapSpreadsheetStatus('CERRADA')).toEqual({ status: 'CERRADA', known: true });
    expect(mapSpreadsheetStatus('')).toEqual({ status: 'RADICADA', known: true });
    expect(mapSpreadsheetStatus('En revisión jurídica')).toEqual({
      status: 'RADICADA',
      known: false,
    });
  });
});
