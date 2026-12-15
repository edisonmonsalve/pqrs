import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { resolveUploadBaseDir } from '../../config/storage.js';
import { FsAttachmentStorage } from '../../modules/mail-ingest/mail-ingest.repository.js';
import { closeDb, db } from './client.js';
import { externalizeEmailHtml, inspectEmailHtmlColumns } from './email-html-migration.js';

const migrationsFolder = resolve(process.cwd(), 'drizzle');

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface Journal {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

// Migración expand que agrega body_html_path. Si una base existente todavía
// tiene body_html, primero aplicamos hasta esta entrada, externalizamos los
// archivos y solo entonces dejamos que la migración contract elimine la columna.
const EXPAND_HTML_MIGRATION_TAG = '0002_left_boomer';

async function applyExpandMigrationsOnly(folder: string): Promise<string> {
  const journal = JSON.parse(
    await readFile(join(folder, 'meta', '_journal.json'), 'utf8'),
  ) as Journal;
  const cutIndex = journal.entries.findIndex((entry) => entry.tag === EXPAND_HTML_MIGRATION_TAG);
  if (cutIndex < 0) {
    throw new Error(`No se encontró la migración expand ${EXPAND_HTML_MIGRATION_TAG}`);
  }

  const entries = journal.entries.slice(0, cutIndex + 1);
  const tempFolder = await mkdtemp(join(tmpdir(), 'pqr-migrate-expand-'));
  await mkdir(join(tempFolder, 'meta'), { recursive: true });
  for (const entry of entries) {
    await copyFile(join(folder, `${entry.tag}.sql`), join(tempFolder, `${entry.tag}.sql`));
  }
  await writeFile(
    join(tempFolder, 'meta', '_journal.json'),
    JSON.stringify({ ...journal, entries }, null, 2),
  );
  await migrate(db, { migrationsFolder: tempFolder });
  return tempFolder;
}

try {
  const columns = await inspectEmailHtmlColumns();
  if (columns.hasLegacyHtml) {
    let tempFolder: string | null = null;
    try {
      if (!columns.hasHtmlPath) {
        tempFolder = await applyExpandMigrationsOnly(migrationsFolder);
      }
      const uploadDir = resolveUploadBaseDir();
      const result = await externalizeEmailHtml(new FsAttachmentStorage(uploadDir), (moved) => {
        if (moved % 50 === 0) {
          console.log(`Externalizados ${moved} cuerpos HTML antes de migrar...`);
        }
      });
      console.log(
        `HTML de correos externalizado a ${uploadDir}: ${result.moved} movidos (${Math.round(result.movedChars / 1024)} KiB), pendientes=${result.pending}.`,
      );
    } finally {
      if (tempFolder) {
        await rm(tempFolder, { recursive: true, force: true });
      }
    }
  }

  await migrate(db, { migrationsFolder });
  console.log(`Migraciones aplicadas desde ${migrationsFolder}`);
} catch (error) {
  console.error('No fue posible aplicar las migraciones', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
