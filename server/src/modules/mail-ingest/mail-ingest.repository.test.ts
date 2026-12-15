import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsAttachmentStorage } from './mail-ingest.repository.js';

describe('FsAttachmentStorage', () => {
  let baseDir: string;
  let storage: FsAttachmentStorage;

  beforeEach(async () => {
    baseDir = await mkdtemp(join(tmpdir(), 'pqr-uploads-'));
    storage = new FsAttachmentStorage(baseDir);
  });

  afterEach(async () => {
    await rm(baseDir, { recursive: true, force: true });
  });

  it('saves, reads and removes a file inside the base directory', async () => {
    const key = 'case-1/email-1.eml';
    await storage.save(key, Buffer.from('raw-email'));

    await expect(storage.read(key)).resolves.toEqual(Buffer.from('raw-email'));
    await expect(readFile(join(baseDir, 'case-1', 'email-1.eml'), 'utf8')).resolves.toBe(
      'raw-email',
    );

    await storage.remove(key);
    await expect(storage.read(key)).rejects.toMatchObject({ code: 'ENOENT' });
    // Borrar un archivo inexistente es idempotente.
    await expect(storage.remove(key)).resolves.toBeUndefined();
  });

  it('rejects keys that escape the base directory', async () => {
    await expect(storage.save('../escape.txt', Buffer.from('x'))).rejects.toThrow(
      'Ruta de archivo inválida',
    );
    await expect(storage.read(join(tmpdir(), 'otro.txt'))).rejects.toThrow(
      'Ruta de archivo inválida',
    );
    await expect(storage.remove('..')).rejects.toThrow('Ruta de archivo inválida');
  });
});
