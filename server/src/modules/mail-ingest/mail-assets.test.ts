import { emailInlineAssetUrl } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import {
  blobStorageKey,
  extensionForContentType,
  normalizeContentId,
  rewriteCidReferences,
  rewriteInlineImages,
} from './mail-assets.js';
import { sha256Hex } from './mail-parser.js';

const ATTACHMENT_ID = '12345678-1234-4123-8123-123456789abc';
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

describe('mail-assets', () => {
  it('builds content-addressed blob keys and extensions', () => {
    const sha = sha256Hex('logo');
    expect(blobStorageKey(sha.toUpperCase())).toBe(`blobs/${sha.slice(0, 2)}/${sha}`);
    expect(extensionForContentType('image/png')).toBe('png');
    expect(extensionForContentType('IMAGE/JPEG; name=x.jpg')).toBe('jpg');
    expect(extensionForContentType('application/pdf')).toBe('pdf');
    expect(extensionForContentType('application/octet-stream')).toBe('bin');
    expect(extensionForContentType('sin-formato')).toBe('bin');
  });

  it('normalizes Content-ID values', () => {
    expect(normalizeContentId(' <Image001.PNG@Example.COM> ')).toBe('image001.png@example.com');
    expect(normalizeContentId('')).toBeNull();
    expect(normalizeContentId(undefined)).toBeNull();
  });

  it('replaces embedded data:image payloads with internal attachment URLs', () => {
    const html = `<p>Hola</p><img alt="logo" src="data:image/png;base64,${PNG_BYTES.toString('base64')}">`;
    let seenAsset: { sha256: string; contentType: string; content: Buffer } | null = null;

    const result = rewriteInlineImages(html, (asset) => {
      seenAsset = asset;
      return ATTACHMENT_ID;
    });

    expect(seenAsset).toEqual({
      sha256: sha256Hex(PNG_BYTES),
      contentType: 'image/png',
      content: PNG_BYTES,
    });
    expect(result).toEqual({
      html: `<p>Hola</p><img alt="logo" src="${emailInlineAssetUrl(ATTACHMENT_ID)}">`,
      replaced: 1,
      unmatched: 0,
    });
  });

  it('keeps unmatched embedded images intact and reports them', () => {
    const dataUri = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
    const html = `<img src="${dataUri}">`;

    const result = rewriteInlineImages(html, () => null);

    expect(result).toEqual({ html, replaced: 0, unmatched: 1 });
  });

  it('replaces cid references including URL-encoded values', () => {
    const result = rewriteCidReferences(
      '<img src="cid:image001.png%40abc"><img src="cid:desconocido@abc">',
      (contentId) => (contentId === 'image001.png@abc' ? ATTACHMENT_ID : null),
    );

    expect(result).toEqual({
      html: `<img src="${emailInlineAssetUrl(ATTACHMENT_ID)}"><img src="cid:desconocido@abc">`,
      replaced: 1,
    });
  });
});
