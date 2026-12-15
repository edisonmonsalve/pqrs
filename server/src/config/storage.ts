import { basename, resolve } from 'node:path';
import { env } from './env.js';

/**
 * Raíz del almacenamiento local de archivos de correo (crudos `.eml`, HTML y
 * adjuntos). Por defecto `data/uploads` en la raíz del repositorio, fuera de
 * `tmp`; se puede sobrescribir con `UPLOAD_DIR` (por ejemplo, un volumen en
 * Docker).
 */
export function resolveUploadBaseDir(cwd = process.cwd()): string {
  if (env.UPLOAD_DIR) {
    return resolve(cwd, env.UPLOAD_DIR);
  }
  const repoRoot = basename(cwd) === 'server' ? resolve(cwd, '..') : cwd;
  return resolve(repoRoot, 'data', 'uploads');
}
