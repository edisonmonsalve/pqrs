import { describe, expect, it } from 'vitest';
import {
  EMAIL_INLINE_ASSET_BASE_URL,
  emailInlineAssetUrl,
  findEmailInlineAssetIds,
  replaceEmailInlineAssetUrls,
} from './cases.js';

const FIRST_ID = '11111111-1111-4111-8111-111111111111';
const SECOND_ID = '22222222-2222-4222-8222-222222222222';

describe('email inline asset URLs', () => {
  it('builds and finds internal asset URLs', () => {
    const html =
      `<img src="${emailInlineAssetUrl(FIRST_ID)}">` +
      `<img src="${emailInlineAssetUrl(FIRST_ID.toUpperCase())}">` +
      `<img src="${emailInlineAssetUrl(SECOND_ID)}">` +
      '<img src="https://assets.pqr.invalid/no-es-uuid">';

    expect(emailInlineAssetUrl(FIRST_ID)).toBe(`${EMAIL_INLINE_ASSET_BASE_URL}/${FIRST_ID}`);
    expect(findEmailInlineAssetIds(html)).toEqual([FIRST_ID, SECOND_ID]);
  });

  it('replaces only resolved internal asset URLs', () => {
    const html = `<img src="${emailInlineAssetUrl(FIRST_ID)}"><img src="${emailInlineAssetUrl(SECOND_ID)}">`;

    const replaced = replaceEmailInlineAssetUrls(html, (attachmentId) =>
      attachmentId === FIRST_ID ? 'blob:primero' : null,
    );

    expect(replaced).toBe(`<img src="blob:primero"><img src="${emailInlineAssetUrl(SECOND_ID)}">`);
  });
});
