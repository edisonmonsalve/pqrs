import { describe, expect, it } from 'vitest';
import { splitEmailFooter } from './email-text.js';

const VEOLIA_FOOTER = `--------------------------------------------------------------------------------------------

Antes de imprimir este mensaje, asegúrese de que es realmente necesario

Uso del correo electrónico de Veolia

Este correo electrónico contiene información confidencial.

--------------------------------------------------------------------------------------------`;

describe('splitEmailFooter', () => {
  it('separates a confidentiality footer after a separator line', () => {
    const body = `Hola María,

Le confirmamos la revisión de su factura.

Quedamos atentos.`;
    const result = splitEmailFooter(`${body}\n\n${VEOLIA_FOOTER}`);

    expect(result.body).toBe(body);
    expect(result.footer).toContain('Antes de imprimir este mensaje');
    expect(result.footer).toContain('Uso del correo electrónico de Veolia');
  });

  it('detects environment/confidentiality markers without accents', () => {
    const result = splitEmailFooter(
      [
        'Estimado usuario:',
        '',
        'Su solicitud fue radicada correctamente.',
        '',
        'Please consider the environment before printing this email',
        'This message is confidential.',
      ].join('\n'),
    );

    expect(result.body).toContain('radicada correctamente');
    expect(result.footer).toContain('Please consider the environment');
  });

  it('returns the whole text as body when there is no footer marker', () => {
    const text = 'Hola,\n\nGracias por escribirnos.\n\nQuedamos atentos.';
    expect(splitEmailFooter(text)).toEqual({ body: text, footer: null });
  });

  it('does not cut at an early marker in the first half', () => {
    const text = [
      'Aviso de confidencialidad: este mensaje es privado.',
      '',
      'Cuerpo largo del mensaje.',
      'Segunda línea del cuerpo.',
      'Tercera línea del cuerpo.',
      'Cuarta línea del cuerpo.',
    ].join('\n');

    const result = splitEmailFooter(text);
    expect(result.footer).toBeNull();
    expect(result.body).toBe(text);
  });
});
