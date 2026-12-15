import { describe, expect, it } from 'vitest';
import {
  createResponseTemplateSchema,
  findUnknownTemplateVariables,
  renderResponseTemplateText,
  updateResponseTemplateSchema,
  type ResponseTemplateVariables,
} from './templates.js';

const VARIABLES: ResponseTemplateVariables = {
  radicado: 'ACU-2026-000042',
  nombre: 'María Pérez',
  correo: 'maria@example.com',
  cliente: 'Acuacar',
  tipo: 'Petición',
  asunto: 'Corte del servicio',
  fecha: '2026-01-05',
  fechaLimite: '2026-01-27',
  poliza: '720562',
  documento: '123456789',
  telefono: '3001234567',
  direccion: 'Calle 1 # 2-3',
};

describe('response template rendering (RF-19)', () => {
  it('replaces known variables with and without spaces', () => {
    const text = 'Hola {{nombre}}, su radicado {{ radicado }} vence el {{fechaLimite}}.';
    expect(renderResponseTemplateText(text, VARIABLES)).toBe(
      'Hola María Pérez, su radicado ACU-2026-000042 vence el 2026-01-27.',
    );
  });

  it('leaves unknown variables untouched and reports them', () => {
    const text = 'Contrato {{contrato}} del caso {{radicado}}';
    expect(findUnknownTemplateVariables(text)).toEqual(['contrato']);
    expect(renderResponseTemplateText(text, VARIABLES)).toBe(
      'Contrato {{contrato}} del caso ACU-2026-000042',
    );
  });

  it('renders empty strings for missing case data', () => {
    const empty: ResponseTemplateVariables = { ...VARIABLES, radicado: '', fechaLimite: '' };
    expect(renderResponseTemplateText('Radicado: {{radicado}}', empty)).toBe('Radicado: ');
  });

  it('validates templates: scope nullable and unknown variables rejected', () => {
    const valid = createResponseTemplateSchema.safeParse({
      name: 'Confirmación de recepción',
      subject: 'Recibimos su solicitud {{radicado}}',
      body: 'Hola {{nombre}}, recibimos su {{tipo}}.',
    });
    expect(valid.success).toBe(true);

    const unknown = createResponseTemplateSchema.safeParse({
      name: 'Con variable no soportada',
      subject: 'Asunto válido',
      body: 'Su contrato {{contrato}}',
    });
    expect(unknown.success).toBe(false);

    const scoped = createResponseTemplateSchema.safeParse({
      clientId: '11111111-1111-4111-8111-111111111111',
      pqrTypeId: null,
      name: 'Plantilla de Acuacar',
      subject: 'Asunto válido',
      body: 'Cuerpo válido',
    });
    expect(scoped.success).toBe(true);
  });

  it('requires at least one field on template updates', () => {
    expect(updateResponseTemplateSchema.safeParse({}).success).toBe(false);
    expect(updateResponseTemplateSchema.safeParse({ active: false }).success).toBe(true);
    expect(updateResponseTemplateSchema.safeParse({ clientId: null }).success).toBe(true);
  });
});
