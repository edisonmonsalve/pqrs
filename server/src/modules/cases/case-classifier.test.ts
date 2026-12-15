import { describe, expect, it } from 'vitest';
import { suggestClassification } from './case-classifier.js';

const base = {
  subject: 'Consulta',
  bodyText: 'Buen día, tengo una duda sobre mi caso.',
  html: null,
  fromEmail: 'ciudadano@gmail.com',
  mailboxEmail: 'pqr@discolsas.com',
  mailFields: null,
};

describe('suggestClassification', () => {
  it('detects Acuacar by sender domain', () => {
    const suggestion = suggestClassification({
      ...base,
      fromEmail: 'formularios@acuacar.com',
    });

    expect(suggestion.clientCode).toBe('ACU');
    expect(suggestion.signals).toContain('dominio-remitente:acuacar.com');
  });

  it('detects Acuacar by the labeled form fields (poliza)', () => {
    const suggestion = suggestClassification({
      ...base,
      mailFields: {
        poliza: '720562',
        documento: null,
        nombre: null,
        correo: null,
        direccion: null,
        telefono: null,
        descripcion: null,
      },
    });

    expect(suggestion.clientCode).toBe('ACU');
    expect(suggestion.signals).toContain('formulario:poliza');
  });

  it('detects a brand by repeated mentions and rejects ties', () => {
    const onlyAcuacar = suggestClassification({
      ...base,
      bodyText:
        'Escribo por Acuacar. En Acuacar no me resolvieron. Acuacar por favor. De nuevo Acuacar.',
    });
    expect(onlyAcuacar.clientCode).toBe('ACU');

    const tied = suggestClassification({
      ...base,
      bodyText:
        'Escribo por Acuacar y por Surtigas. Acuacar y Surtigas. Acuacar y Surtigas otra vez. Acuacar y Surtigas.',
    });
    expect(tied.clientCode).toBeNull();
  });

  it('detects Surtigas by domain symmetrically', () => {
    const suggestion = suggestClassification({ ...base, fromEmail: 'avisos@surtigas.com' });
    expect(suggestion.clientCode).toBe('SUR');
  });

  it('does not suggest a client from a single brand mention', () => {
    const suggestion = suggestClassification({
      ...base,
      bodyText: 'Mi recibo de Acuacar llegó ayer.',
    });
    expect(suggestion.clientCode).toBeNull();
  });

  it('detects PQR type from an explicit word in the subject', () => {
    const suggestion = suggestClassification({
      ...base,
      subject: 'Queja por mala atención en oficina',
    });
    expect(suggestion.pqrTypeCode).toBe('QUE');
  });

  it('detects PET from «petición» but not from the generic «solicitud»', () => {
    expect(
      suggestClassification({ ...base, bodyText: 'Elevo petición formal de información.' })
        .pqrTypeCode,
    ).toBe('PET');

    // «solicitud» es boilerplate del formulario Acuacar: no debe clasificar.
    expect(
      suggestClassification({
        ...base,
        bodyText: 'Descripción solicitud del usuario: solicito revisión de mi caso.',
      }).pqrTypeCode,
    ).toBeNull();
  });

  it('requires more than the top score when two types tie', () => {
    const suggestion = suggestClassification({
      ...base,
      bodyText: 'Presento reclamo y también una queja por este reclamo.',
    });
    expect(suggestion.pqrTypeCode).toBeNull();
  });

  it('medium words alone do not classify a type', () => {
    const suggestion = suggestClassification({
      ...base,
      bodyText: 'Me llegó un cobro raro en el mes de mayo.',
    });
    expect(suggestion.pqrTypeCode).toBeNull();
  });

  it('combines client and type suggestions independently', () => {
    const suggestion = suggestClassification({
      ...base,
      fromEmail: 'formularios@acuacar.com',
      subject: 'Reclamo por cobro en mi factura',
    });
    expect(suggestion.clientCode).toBe('ACU');
    expect(suggestion.pqrTypeCode).toBe('REC');
  });
});
