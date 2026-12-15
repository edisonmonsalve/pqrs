import type { RowDataPacket } from 'mysql2/promise';
import { resolveUploadBaseDir } from '../../config/storage.js';
import { FsAttachmentStorage } from '../../modules/mail-ingest/mail-ingest.repository.js';
import { closeDb, pool } from './client.js';

interface EmailHtmlRow extends RowDataPacket {
  id: string;
  case_id: string;
  body_html: string;
}

const BATCH_SIZE = 25;

async function hasLegacyColumn(): Promise<boolean> {
  const [rows] = await pool.query<Array<{ total: number } & RowDataPacket>>(
    `SELECT COUNT(*) AS total
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'email_messages'
       AND COLUMN_NAME = 'body_html'`,
  );
  return Number(rows[0]?.total ?? 0) > 0;
}

/**
 * Migración de datos expand/contract: mueve `email_messages.body_html` a
 * archivos en el almacenamiento local (`<caseId>/<emailId>.html`) y deja en la
 * base solo la ruta relativa en `body_html_path`. Es idempotente y debe
 * ejecutarse entre las migraciones 0002 (agrega la columna) y 0003 (elimina
 * `body_html`). Los entornos nuevos no tienen filas que migrar.
 */
async function main(): Promise<void> {
  if (!(await hasLegacyColumn())) {
    console.log('La columna email_messages.body_html ya no existe; no hay nada que externalizar.');
    return;
  }

  const uploadDir = resolveUploadBaseDir();
  const storage = new FsAttachmentStorage(uploadDir);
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
      if (moved % 50 === 0) {
        console.log(`Externalizados ${moved} cuerpos HTML...`);
      }
    }
  }

  const [pendingRows] = await pool.query<Array<{ pendientes: number } & RowDataPacket>>(
    'SELECT COUNT(*) AS pendientes FROM email_messages WHERE body_html IS NOT NULL',
  );
  const [linkedRows] = await pool.query<Array<{ vinculados: number } & RowDataPacket>>(
    'SELECT COUNT(*) AS vinculados FROM email_messages WHERE body_html_path IS NOT NULL',
  );
  console.log(
    `Listo: ${moved} cuerpos HTML movidos a ${uploadDir} (${Math.round(movedChars / 1024)} KiB de texto); pendientes=${Number(pendingRows[0]?.pendientes ?? 0)}, vinculados=${Number(linkedRows[0]?.vinculados ?? 0)}.`,
  );
}

try {
  await main();
} catch (error) {
  console.error('No fue posible externalizar el HTML de los correos', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
