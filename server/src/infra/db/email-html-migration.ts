import type { RowDataPacket } from 'mysql2/promise';
import type { AttachmentStorage } from '../../modules/mail-ingest/mail-ingest.types.js';
import { pool } from './client.js';

interface EmailHtmlRow extends RowDataPacket {
  id: string;
  case_id: string;
  body_html: string;
}

const BATCH_SIZE = 25;

export async function inspectEmailHtmlColumns(): Promise<{
  hasLegacyHtml: boolean;
  hasHtmlPath: boolean;
}> {
  const [rows] = await pool.query<
    Array<{ column_name: string; table_name: string } & RowDataPacket>
  >(
    `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'email_messages'
       AND COLUMN_NAME IN ('body_html', 'body_html_path')`,
  );
  const columns = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
  return {
    hasLegacyHtml: columns.has('email_messages.body_html'),
    hasHtmlPath: columns.has('email_messages.body_html_path'),
  };
}

/**
 * Migración de datos expand/contract: mueve `email_messages.body_html` a
 * archivos en el almacenamiento local (`<caseId>/<emailId>.html`) y deja en la
 * base solo la ruta relativa en `body_html_path`. Es idempotente: las filas ya
 * externalizadas tienen `body_html = NULL` y no se vuelven a procesar.
 */
export async function externalizeEmailHtml(
  storage: AttachmentStorage,
  onProgress?: (moved: number) => void,
): Promise<{ moved: number; movedChars: number; pending: number; linked: number }> {
  let moved = 0;
  let movedChars = 0;

  for (;;) {
    const [rows] = await pool.query<EmailHtmlRow[]>(
      `SELECT id, case_id, body_html
       FROM email_messages
       WHERE body_html IS NOT NULL
       ORDER BY created_at ASC, id ASC
       LIMIT ${BATCH_SIZE}`,
    );
    if (rows.length === 0) {
      break;
    }

    for (const row of rows) {
      const storageKey = `${row.case_id}/${row.id}.html`;
      await storage.save(storageKey, Buffer.from(row.body_html, 'utf8'));
      await pool.query(
        'UPDATE email_messages SET body_html_path = ?, body_html = NULL WHERE id = ?',
        [storageKey, row.id],
      );
      moved += 1;
      movedChars += row.body_html.length;
      onProgress?.(moved);
    }
  }

  const [pendingRows] = await pool.query<Array<{ pendientes: number } & RowDataPacket>>(
    'SELECT COUNT(*) AS pendientes FROM email_messages WHERE body_html IS NOT NULL',
  );
  const [linkedRows] = await pool.query<Array<{ vinculados: number } & RowDataPacket>>(
    'SELECT COUNT(*) AS vinculados FROM email_messages WHERE body_html_path IS NOT NULL',
  );
  return {
    moved,
    movedChars,
    pending: Number(pendingRows[0]?.pendientes ?? 0),
    linked: Number(linkedRows[0]?.vinculados ?? 0),
  };
}
