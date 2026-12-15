import { asc, eq, isNull } from 'drizzle-orm';
import { MAIL_FIELD_KEYS, type StoredMailFields } from '@pqr/shared';
import { resolveUploadBaseDir } from '../../config/storage.js';
import { extractMailFields } from '../../modules/mail-ingest/mail-fields.js';
import { FsAttachmentStorage } from '../../modules/mail-ingest/mail-ingest.repository.js';
import { closeDb, db } from './client.js';
import { cases, emailMessages } from './schema.js';

// Backfill idempotente de campos etiquetados (RF-03) para casos históricos:
// por cada caso sin mail_fields_json se revisan sus correos en orden de
// ingesta (body_text y HTML en archivo) y se guarda la primera extracción
// con al menos un campo reconocido. Sin valores en el log: solo conteos.

try {
  const storage = new FsAttachmentStorage(resolveUploadBaseDir());

  const rows = await db
    .select({
      caseId: cases.id,
      bodyText: emailMessages.bodyText,
      bodyHtmlPath: emailMessages.bodyHtmlPath,
    })
    .from(emailMessages)
    .innerJoin(cases, eq(emailMessages.caseId, cases.id))
    .where(isNull(cases.mailFieldsJson))
    .orderBy(asc(emailMessages.receivedAt), asc(emailMessages.id));

  const caseIds = new Set(rows.map((row) => row.caseId));
  const updates = new Map<string, StoredMailFields>();

  for (const row of rows) {
    if (updates.has(row.caseId)) continue;

    let html: string | null = null;
    if (row.bodyHtmlPath) {
      try {
        html = (await storage.read(row.bodyHtmlPath)).toString('utf8');
      } catch {
        html = null;
      }
    }

    const extraction = extractMailFields({ text: row.bodyText, html });
    if (extraction.hasAny) {
      updates.set(row.caseId, extraction.fields);
    }
  }

  for (const [caseId, fields] of updates) {
    await db.update(cases).set({ mailFieldsJson: fields }).where(eq(cases.id, caseId));
  }

  const fieldCounts = Object.fromEntries(MAIL_FIELD_KEYS.map((key) => [key, 0]));
  for (const fields of updates.values()) {
    for (const key of MAIL_FIELD_KEYS) {
      if (fields[key]) fieldCounts[key] = (fieldCounts[key] ?? 0) + 1;
    }
  }

  console.log(
    `Casos sin campos revisados: ${caseIds.size}; actualizados: ${updates.size}; ` +
      `sin campos reconocibles: ${caseIds.size - updates.size}.`,
  );
  console.log(`Campos por clave (casos actualizados): ${JSON.stringify(fieldCounts)}`);
} catch (error) {
  console.error('No fue posible extraer los campos etiquetados históricos', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
