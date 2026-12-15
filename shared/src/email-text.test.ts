import { describe, expect, it } from 'vitest';
import {
  prepareEmailHtmlImages,
  splitEmailFooter,
  startsWithEmailFooterMarker,
} from './email-text.js';

const VEOLIA_FOOTER = `--------------------------------------------------------------------------------------------

Antes de imprimir este mensaje, asegúrese de que es realmente necesario

Uso del correo electrónico de Veolia

Este correo electrónico contiene información confidencial.

--------------------------------------------------------------------------------------------`;

describe('prepareEmailHtmlImages', () => {
  it('promotes lazy data-src images that have an empty or placeholder src', () => {
    const html = [
      '<img src="" data-src="https://cdn.example.com/foto.jpg" alt="Foto">',
      '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAIIMMPPLdSVN7IQA7" data-original="https://cdn.example.com/logo.png">',
      '<img data-lazy-src="//cdn.example.com/banner.jpg">',
    ].join('');

    const prepared = prepareEmailHtmlImages(html);

    expect(prepared).toContain('src="https://cdn.example.com/foto.jpg"');
    expect(prepared).toContain('src="https://cdn.example.com/logo.png"');
    expect(prepared).toContain('src="https://cdn.example.com/banner.jpg"');
  });

  it('keeps real src values and internal asset URLs untouched', () => {
    const html =
      '<img src="https://example.com/a.jpg"><img src="https://assets.pqr.invalid/11111111-1111-4111-8111-111111111111">';
    expect(prepareEmailHtmlImages(html)).toBe(html);
  });

  it('marks unresolved cid images with visible alt text instead of a broken icon', () => {
    const prepared = prepareEmailHtmlImages('<img src="cid:img123@host">');
    expect(prepared).toContain('alt="Imagen no disponible en el correo"');
  });
});

describe('startsWithEmailFooterMarker', () => {
  it('recognizes corporate footer openings in ES/EN/FR', () => {
    expect(startsWithEmailFooterMarker('Antes de imprimir este mensaje…')).toBe(true);
    expect(startsWithEmailFooterMarker('Please consider the environment before printing')).toBe(
      true,
    );
    expect(startsWithEmailFooterMarker('AVISO DE CONFIDENCIALIDAD — Veolia')).toBe(true);
    expect(startsWithEmailFooterMarker('Hola María, le confirmamos…')).toBe(false);
  });
});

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
