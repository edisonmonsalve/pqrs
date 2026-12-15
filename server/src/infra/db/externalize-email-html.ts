import { resolveUploadBaseDir } from '../../config/storage.js';
import { FsAttachmentStorage } from '../../modules/mail-ingest/mail-ingest.repository.js';
import { closeDb } from './client.js';
import { externalizeEmailHtml, inspectEmailHtmlColumns } from './email-html-migration.js';

try {
  const { hasLegacyHtml } = await inspectEmailHtmlColumns();
  if (!hasLegacyHtml) {
    console.log('La columna email_messages.body_html ya no existe; no hay nada que externalizar.');
  } else {
    const uploadDir = resolveUploadBaseDir();
    const result = await externalizeEmailHtml(new FsAttachmentStorage(uploadDir), (moved) => {
      if (moved % 50 === 0) {
        console.log(`Externalizados ${moved} cuerpos HTML...`);
      }
    });
    console.log(
      `Listo: ${result.moved} cuerpos HTML movidos a ${uploadDir} (${Math.round(result.movedChars / 1024)} KiB de texto); pendientes=${result.pending}, vinculados=${result.linked}.`,
    );
  }
} catch (error) {
  console.error('No fue posible externalizar el HTML de los correos', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
