import { resolveUploadBaseDir } from '../../config/storage.js';
import { FsAttachmentStorage } from '../../modules/mail-ingest/mail-ingest.repository.js';
import { closeDb } from './client.js';
import {
  normalizeAttachmentBlobs,
  rewriteStoredEmailHtml,
  type EmailAssetsMigrationStep,
} from './email-assets-migration.js';

function mib(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

try {
  const uploadDir = resolveUploadBaseDir();
  const storage = new FsAttachmentStorage(uploadDir);
  let lastHtmlPrinted = 0;
  let lastBlobPrinted = 0;
  const onProgress = (step: EmailAssetsMigrationStep, processed: number, total: number) => {
    if (step === 'html' && (processed === total || processed - lastHtmlPrinted >= 100)) {
      lastHtmlPrinted = processed;
      console.log(`HTML revisados: ${processed}/${total}`);
    }
    if (step === 'attachments' && (processed === total || processed - lastBlobPrinted >= 100)) {
      lastBlobPrinted = processed;
      console.log(`Grupos de adjuntos revisados: ${processed}/${total}`);
    }
  };

  console.log(`Optimizando HTML y adjuntos de correo en ${uploadDir}...`);
  const html = await rewriteStoredEmailHtml(storage, onProgress);
  console.log(
    `HTML: ${html.emailsScanned} revisados, ${html.emailsChanged} reescritos, ` +
      `${html.imagesReplaced} imágenes embebidas reemplazadas, ${html.imagesUnmatched} sin coincidencia; ` +
      `tamaño ${mib(html.bytesBefore)} -> ${mib(html.bytesAfter)}.`,
  );

  const blobs = await normalizeAttachmentBlobs(storage, onProgress);
  console.log(
    `Adjuntos: ${blobs.groupsScanned} grupos por SHA-256, ${blobs.groupsNormalized} normalizados, ` +
      `${blobs.rowsUpdated} filas actualizadas, ${blobs.legacyFilesRemoved} archivos duplicados eliminados.`,
  );
  if (html.imagesUnmatched > 0) {
    console.warn(
      `Atención: ${html.imagesUnmatched} imágenes embebidas no tenían un adjunto con el mismo SHA-256 y se conservaron tal cual.`,
    );
  }
} catch (error) {
  console.error('No fue posible optimizar los HTML y adjuntos de correo', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
