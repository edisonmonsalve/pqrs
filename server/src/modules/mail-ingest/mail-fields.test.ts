import { describe, expect, it } from 'vitest';
import {
  extractMailFields,
  extractMailFieldsFromHtml,
  extractMailFieldsFromText,
} from './mail-fields.js';

const ACUACAR_HTML = `
<html><body>
<table>
  <tr><td><p><font>Póliza</font></p></td><td><p><span>720562</span></p></td></tr>
  <tr><td>Nombre completo</td><td><span class="gmail_default">María Pérez</span></td></tr>
  <tr><td>Cedula</td><td></td></tr>
  <tr><td>Correo Electrónico</td><td>maria@example.com</td></tr>
  <tr><td>Teléfono de contacto (celular y/o fijo)</td><td>3001234567</td></tr>
  <tr><td>Dirección</td><td>Calle 1 # 2-3</td></tr>
  <tr><td>Descripción solicitud del usuario</td><td>Solicito revisión de mi factura</td></tr>
</table>
</body></html>`;

const ACUACAR_TEXT = [
  'Señores Acuacar:',
  '',
  'Póliza',
  '',
  '720562',
  '',
  'Nombre completo',
  'María Pérez',
  '',
  'Cedula',
  '',
  '',
  'Correo Electrónico',
  '',
  'maria@example.com',
  '',
  'Telefono de contacto (celular y/o fijo)',
  '3001234567',
  '',
  'Dirección',
  'Calle 1 # 2-3',
  '',
  'Descripción solicitud del usuario',
  '',
  'Solicito revisión de mi factura',
  '',
  '',
  'AVISO DE CONFIDENCIALIDAD',
].join('\n');

describe('extractMailFields (RF-03)', () => {
  it('extracts the Acuacar labeled fields from the HTML table', () => {
    const fields = extractMailFieldsFromHtml(ACUACAR_HTML);

    expect(fields).toEqual({
      poliza: '720562',
      documento: null,
      nombre: 'María Pérez',
      correo: 'maria@example.com',
      direccion: 'Calle 1 # 2-3',
      telefono: '3001234567',
      descripcion: 'Solicito revisión de mi factura',
    });
  });

  it('extracts labeled fields from plain text (label line + value lines)', () => {
    const fields = extractMailFieldsFromText(ACUACAR_TEXT);

    expect(fields.poliza).toBe('720562');
    expect(fields.nombre).toBe('María Pérez');
    expect(fields.documento).toBeNull();
    expect(fields.correo).toBe('maria@example.com');
    expect(fields.telefono).toBe('3001234567');
    expect(fields.direccion).toBe('Calle 1 # 2-3');
    expect(fields.descripcion).toBe('Solicito revisión de mi factura');
  });

  it('supports inline «Label: value» text lines and accent-insensitive labels', () => {
    const fields = extractMailFieldsFromText(
      ['POLIZA: 12345', 'Cedula: 998877', 'Descripción: Una fuga en mi casa'].join('\n'),
    );

    expect(fields.poliza).toBe('12345');
    expect(fields.documento).toBe('998877');
    expect(fields.descripcion).toBe('Una fuga en mi casa');
  });

  it('supports three-cell rows (label | : | value) and decodes entities', () => {
    const fields = extractMailFieldsFromHtml(
      '<table><tr><td>Póliza</td><td>:</td><td>A&amp;B-1</td></tr></table>',
    );

    expect(fields.poliza).toBe('A&B-1');
  });

  it('merges HTML first and fills the rest from text, reporting missing fields', () => {
    const result = extractMailFields({ text: ACUACAR_TEXT, html: ACUACAR_HTML });

    expect(result.fields.documento).toBeNull();
    expect(result.fields.poliza).toBe('720562');
    expect(result.missingFields).toEqual(['documento']);
    expect(result.hasAny).toBe(true);
  });

  it('returns empty extraction for bodies without known labels (e.g. Surtigas)', () => {
    const result = extractMailFields({
      text: 'Hola, quiero información sobre mi producto.\nGracias.',
      html: '<html><body><p>Hola, quiero información sobre mi producto.</p></body></html>',
    });

    expect(result.hasAny).toBe(false);
    expect(result.missingFields).toHaveLength(7);
    expect(result.fields).toEqual({
      poliza: null,
      documento: null,
      nombre: null,
      correo: null,
      direccion: null,
      telefono: null,
      descripcion: null,
    });
  });

  it('keeps the first non-empty occurrence when a label repeats (forwarded copies)', () => {
    const fields = extractMailFieldsFromText(
      ['Póliza:', '', '111', '', 'Póliza:', '', '222'].join('\n'),
    );

    expect(fields.poliza).toBe('111');
  });
});
