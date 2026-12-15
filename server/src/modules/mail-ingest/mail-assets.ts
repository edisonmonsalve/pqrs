import { emailInlineAssetUrl } from '@pqr/shared';
import { sha256Hex } from './mail-parser.js';

const DATA_IMAGE_PATTERN = /data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)/gi;
const CID_PATTERN = /\bcid:([^"'\s<>()]+)/gi;

const EXTENSION_BY_CONTENT_TYPE: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/tiff': 'tif',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'application/octet-stream': 'bin',
};

export interface InlineImageAsset {
  sha256: string;
  contentType: string;
  content: Buffer;
}

/** Clave compartida y direccionada por contenido para adjuntos e imágenes. */
export function blobStorageKey(sha256: string): string {
  const normalized = sha256.toLowerCase();
  return `blobs/${normalized.slice(0, 2)}/${normalized}`;
}

export function extensionForContentType(contentType: string): string {
  const normalized = contentType.toLowerCase().split(';')[0]?.trim() ?? '';
  const known = EXTENSION_BY_CONTENT_TYPE[normalized];
  if (known) return known;
  const subtype = normalized
    .split('/')[1]
    ?.replace(/[^a-z0-9]/g, '')
    .slice(0, 8);
  return subtype || 'bin';
}

export function normalizeContentId(value: string | null | undefined): string | null {
  const normalized = value?.trim().replace(/^<|>$/g, '').toLowerCase();
  return normalized || null;
}

/**
 * Reemplaza imágenes `data:image/...;base64,...` embebidas en el HTML por URLs
 * internas que apuntan al adjunto correspondiente. El HTML resultante es
 * liviano y no duplica los bytes que ya viven como blobs de adjuntos.
 */
export function rewriteInlineImages(
  html: string,
  resolve: (asset: InlineImageAsset) => string | null,
): { html: string; replaced: number; unmatched: number } {
  let replaced = 0;
  let unmatched = 0;
  const output = html.replace(DATA_IMAGE_PATTERN, (match, mime: string, payload: string) => {
    const encoded = payload.replace(/\s+/g, '');
    if (!encoded) {
      unmatched += 1;
      return match;
    }
    const content = Buffer.from(encoded, 'base64');
    if (content.length === 0) {
      unmatched += 1;
      return match;
    }
    const asset: InlineImageAsset = {
      sha256: sha256Hex(content),
      contentType: mime.toLowerCase(),
      content,
    };
    const attachmentId = resolve(asset);
    if (!attachmentId) {
      unmatched += 1;
      return match;
    }
    replaced += 1;
    return emailInlineAssetUrl(attachmentId);
  });
  return { html: output, replaced, unmatched };
}

/** Reemplaza referencias `cid:` por URLs internas cuando hay un adjunto relacionado. */
export function rewriteCidReferences(
  html: string,
  resolve: (contentId: string) => string | null,
): { html: string; replaced: number } {
  let replaced = 0;
  const output = html.replace(CID_PATTERN, (match, rawCid: string) => {
    let decoded = rawCid;
    try {
      decoded = decodeURIComponent(rawCid);
    } catch {
      // Se conserva el valor original si no es URL-encoded.
    }
    const contentId = normalizeContentId(decoded);
    if (!contentId) return match;
    const attachmentId = resolve(contentId);
    if (!attachmentId) return match;
    replaced += 1;
    return emailInlineAssetUrl(attachmentId);
  });
  return { html: output, replaced };
}
