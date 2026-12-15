import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { blobStorageKey, rewriteInlineImages } from '../../modules/mail-ingest/mail-assets.js';
import { sha256Hex } from '../../modules/mail-ingest/mail-parser.js';
import type { AttachmentStorage } from '../../modules/mail-ingest/mail-ingest.types.js';
import { pool } from './client.js';

interface EmailHtmlRow extends RowDataPacket {
  id: string;
  body_html_path: string;
}

interface AttachmentLinkRow extends RowDataPacket {
  id: string;
  email_message_id: string;
  sha256: string;
}

interface AttachmentBlobRow extends RowDataPacket {
  id: string;
  sha256: string;
  storage_key: string;
}

export type EmailAssetsMigrationStep = 'html' | 'attachments';

export interface RewriteStoredEmailHtmlResult {
  emailsScanned: number;
  emailsChanged: number;
  imagesReplaced: number;
  imagesUnmatched: number;
  bytesBefore: number;
  bytesAfter: number;
}

export interface NormalizeAttachmentBlobsResult {
  groupsScanned: number;
  groupsNormalized: number;
  rowsUpdated: number;
  legacyFilesRemoved: number;
}

/**
 * Reprocesa los HTML históricos: reemplaza las imágenes `data:image` base64 por
 * URLs internas que apuntan a los adjuntos del mismo correo (cotejados por
 * SHA-256). Es idempotente: los HTML ya normalizados no contienen `data:image`
 * y no se reescriben. El `.eml` original permanece como fuente canónica.
 */
export async function rewriteStoredEmailHtml(
  storage: AttachmentStorage,
  onProgress?: (step: EmailAssetsMigrationStep, processed: number, total: number) => void,
): Promise<RewriteStoredEmailHtmlResult> {
  const [emailRows] = await pool.query<EmailHtmlRow[]>(
    `SELECT id, body_html_path
     FROM email_messages
     WHERE body_html_path IS NOT NULL
     ORDER BY created_at ASC, id ASC`,
  );
  const [attachmentRows] = await pool.query<AttachmentLinkRow[]>(
    `SELECT id, email_message_id, sha256
     FROM attachments
     ORDER BY email_message_id ASC, created_at ASC, id ASC`,
  );

  const byEmail = new Map<string, Map<string, string>>();
  for (const row of attachmentRows) {
    let bySha = byEmail.get(row.email_message_id);
    if (!bySha) {
      bySha = new Map<string, string>();
      byEmail.set(row.email_message_id, bySha);
    }
    const sha = row.sha256.toLowerCase();
    if (!bySha.has(sha)) bySha.set(sha, row.id);
  }

  let emailsScanned = 0;
  let emailsChanged = 0;
  let imagesReplaced = 0;
  let imagesUnmatched = 0;
  let bytesBefore = 0;
  let bytesAfter = 0;

  for (const email of emailRows) {
    const before = await storage.read(email.body_html_path);
    const attachments = byEmail.get(email.id) ?? new Map<string, string>();
    const result = rewriteInlineImages(before.toString('utf8'), (asset) => {
      return attachments.get(asset.sha256) ?? null;
    });

    emailsScanned += 1;
    imagesReplaced += result.replaced;
    imagesUnmatched += result.unmatched;
    bytesBefore += before.length;

    if (result.replaced > 0) {
      const after = Buffer.from(result.html, 'utf8');
      await storage.save(email.body_html_path, after);
      emailsChanged += 1;
      bytesAfter += after.length;
    } else {
      bytesAfter += before.length;
    }
    onProgress?.('html', emailsScanned, emailRows.length);
  }

  return {
    emailsScanned,
    emailsChanged,
    imagesReplaced,
    imagesUnmatched,
    bytesBefore,
    bytesAfter,
  };
}

/**
 * Lleva los adjuntos históricos al almacenamiento direccionado por contenido:
 * copia el binario a `blobs/<sha[:2]>/<sha>`, actualiza `attachments.storage_key`
 * de todas las filas con el mismo hash y elimina los archivos duplicados
 * antiguos. Verifica el SHA-256 antes de escribir y es idempotente.
 */
export async function normalizeAttachmentBlobs(
  storage: AttachmentStorage,
  onProgress?: (step: EmailAssetsMigrationStep, processed: number, total: number) => void,
): Promise<NormalizeAttachmentBlobsResult> {
  const [rows] = await pool.query<AttachmentBlobRow[]>(
    `SELECT id, sha256, storage_key
     FROM attachments
     ORDER BY sha256 ASC, created_at ASC, id ASC`,
  );

  const groups = new Map<string, AttachmentBlobRow[]>();
  for (const row of rows) {
    const sha = row.sha256.toLowerCase();
    const list = groups.get(sha) ?? [];
    list.push(row);
    groups.set(sha, list);
  }

  const legacyKeys = new Set<string>();
  let groupsNormalized = 0;
  let rowsUpdated = 0;
  let processed = 0;

  for (const [sha, group] of groups) {
    processed += 1;
    const target = blobStorageKey(sha);
    const legacyRows = group.filter((row) => row.storage_key !== target);
    for (const row of legacyRows) {
      legacyKeys.add(row.storage_key);
    }
    if (legacyRows.length === 0) {
      onProgress?.('attachments', processed, groups.size);
      continue;
    }

    const candidates = [...new Set([target, ...group.map((row) => row.storage_key)])];
    let content: Buffer | null = null;
    let sourceWasTarget = false;
    for (const candidate of candidates) {
      try {
        const buffer = await storage.read(candidate);
        if (sha256Hex(buffer) !== sha) {
          throw new Error(
            `El contenido de ${candidate} no coincide con su SHA-256 (${sha}); migración detenida.`,
          );
        }
        content = buffer;
        sourceWasTarget = candidate === target;
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
          continue;
        }
        throw error;
      }
    }
    if (!content) {
      throw new Error(`No se encontró el archivo fuente del adjunto con SHA-256 ${sha}`);
    }
    if (!sourceWasTarget) {
      await storage.save(target, content);
    }

    const [result] = await pool.query<ResultSetHeader>(
      'UPDATE attachments SET storage_key = ? WHERE sha256 = ? AND storage_key <> ?',
      [target, sha, target],
    );
    if (result.affectedRows > 0) {
      groupsNormalized += 1;
      rowsUpdated += result.affectedRows;
    }
    onProgress?.('attachments', processed, groups.size);
  }

  let legacyFilesRemoved = 0;
  if (legacyKeys.size > 0) {
    const [currentRows] = await pool.query<Array<{ storage_key: string } & RowDataPacket>>(
      'SELECT DISTINCT storage_key FROM attachments',
    );
    const referenced = new Set(currentRows.map((row) => row.storage_key));
    for (const key of legacyKeys) {
      if (referenced.has(key)) continue;
      await storage.remove(key);
      legacyFilesRemoved += 1;
    }
  }

  return {
    groupsScanned: groups.size,
    groupsNormalized,
    rowsUpdated,
    legacyFilesRemoved,
  };
}
