import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { createContainer } from '../../container.js';
import { AppError } from '../../infra/http/errors.js';
import { closeDb, db } from './client.js';
import { cases, clients, pqrTypes, users } from './schema.js';
import {
  mapSpreadsheetStatus,
  normalizeCatalogKey,
  parseCsv,
  parseSpreadsheetDate,
  pick,
  rowsToRecords,
} from './spreadsheet-csv.js';
import type { ImportMigratedCaseInput } from '../../modules/cases/case.service.js';

// Importación del histórico de la hoja de cálculo (RF-32, ADR-016).
// Por defecto es dry-run: valida y concilia sin escribir. Con --apply crea
// los casos como MIGRATED fila a fila, omitiendo duplicados por radicado.
// Uso: npm run db:import-history -w @pqr/server -- [--apply] <ruta.csv>

const apply = process.argv.includes('--apply');
const fileArg = process.argv.slice(2).find((arg) => !arg.startsWith('--'));

interface CatalogEntry {
  id: string;
  code: string;
  name: string;
}

function resolveCatalog(entries: CatalogEntry[], raw: string): CatalogEntry | null {
  if (!raw.trim()) return null;
  const wantedCode = raw.trim().toUpperCase();
  const byCode = entries.find((entry) => entry.code.toUpperCase() === wantedCode);
  if (byCode) return byCode;
  const wantedName = normalizeCatalogKey(raw);
  return entries.find((entry) => normalizeCatalogKey(entry.name) === wantedName) ?? null;
}

try {
  if (!fileArg) {
    throw new Error(
      'Indica la ruta del CSV: npm run db:import-history -w @pqr/server -- [--apply] <ruta.csv>',
    );
  }

  const text = await readFile(fileArg, 'utf8');
  const records = rowsToRecords(parseCsv(text));
  const { caseService } = createContainer();

  const [clientRows, typeRows, userRows, existingRadicados, adminRows] = await Promise.all([
    db.select({ id: clients.id, code: clients.code, name: clients.name }).from(clients),
    db.select({ id: pqrTypes.id, code: pqrTypes.code, name: pqrTypes.name }).from(pqrTypes),
    db.select({ id: users.id, email: users.email, active: users.active }).from(users),
    db.select({ radicado: cases.radicado }).from(cases),
    db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.role, 'ADMINISTRADOR'))
      .orderBy(asc(users.createdAt))
      .limit(1),
  ]);

  const admin = adminRows[0];
  if (apply && !admin) {
    throw new Error('No hay un administrador activo para firmar la importación');
  }
  const actor = admin ? { id: admin.id, role: 'ADMINISTRADOR' as const } : null;

  const usersByEmail = new Map(
    userRows.filter((user) => user.active).map((user) => [user.email.toLowerCase(), user.id]),
  );
  const existing = new Set(
    existingRadicados.map((row) => row.radicado).filter((value): value is string => Boolean(value)),
  );

  const seenInFile = new Set<string>();
  const problems: string[] = [];
  let valid = 0;
  let imported = 0;
  let duplicateRadicado = 0;
  let invalidRows = 0;
  let unknownStatus = 0;
  let unresolvedClient = 0;
  let unresolvedType = 0;
  let placeholderEmail = 0;

  const pendingImports: ImportMigratedCaseInput[] = [];

  records.forEach((record, index) => {
    const rowNumber = index + 2;

    const receivedAt = parseSpreadsheetDate(
      pick(record, ['fecha_recepcion', 'fecha', 'fecha_radicacion', 'date']),
    );
    if (!receivedAt) {
      invalidRows += 1;
      problems.push(`fila ${rowNumber}: fecha de recepción inválida o vacía`);
      return;
    }

    const subject = pick(record, ['asunto', 'titulo', 'descripcion_asunto']);
    if (!subject) {
      invalidRows += 1;
      problems.push(`fila ${rowNumber}: asunto vacío`);
      return;
    }

    const radicado = pick(record, ['radicado', 'radicado_historico', 'numero_radicado']) || null;
    if (radicado) {
      if (seenInFile.has(radicado) || existing.has(radicado)) {
        duplicateRadicado += 1;
        problems.push(`fila ${rowNumber}: radicado duplicado, se omite`);
        return;
      }
      seenInFile.add(radicado);
    }

    const clientRaw = pick(record, ['cliente', 'codigo_cliente', 'cod_cliente', 'client']);
    const client = clientRaw ? resolveCatalog(clientRows, clientRaw) : null;
    if (clientRaw && !client) unresolvedClient += 1;

    const typeRaw = pick(record, ['tipo', 'tipo_pqr', 'cod_tipo', 'clase']);
    const pqrType = typeRaw ? resolveCatalog(typeRows, typeRaw) : null;
    if (typeRaw && !pqrType) unresolvedType += 1;

    const { status, known } = mapSpreadsheetStatus(pick(record, ['estado', 'status']));
    if (!known) unknownStatus += 1;

    let senderEmail = pick(record, [
      'correo_peticionario',
      'correo',
      'email',
      'correo_electronico',
    ]);
    if (!senderEmail || !senderEmail.includes('@')) {
      senderEmail = `migrado-fila${rowNumber}@sin-correo.invalid`;
      placeholderEmail += 1;
    }

    const responsableRaw = pick(record, [
      'responsable',
      'responsable_correo',
      'asignado',
      'auxiliar',
    ]);
    const assigneeId = responsableRaw
      ? (usersByEmail.get(responsableRaw.trim().toLowerCase()) ?? null)
      : null;

    valid += 1;
    pendingImports.push({
      rowNumber,
      status,
      clientId: client?.id ?? null,
      pqrTypeId: pqrType?.id ?? null,
      assigneeId,
      radicado,
      subject: subject.slice(0, 500),
      senderEmail: senderEmail.slice(0, 254),
      senderName:
        pick(record, ['nombre_peticionario', 'nombre', 'peticionario']).slice(0, 160) || null,
      receivedAt,
      description: pick(record, ['descripcion', 'detalle', 'observaciones', 'comentarios']) || null,
    });
  });

  if (apply && actor) {
    const context = {
      requestId: `import-history-${randomUUID()}`,
      userAgent: 'pqr-import-history',
      ip: null,
    };
    for (const input of pendingImports) {
      try {
        await caseService.importMigratedCase(input, actor, context);
        imported += 1;
        if (input.radicado) existing.add(input.radicado);
      } catch (error) {
        if (error instanceof AppError && error.status === 409) {
          duplicateRadicado += 1;
          problems.push(`fila ${input.rowNumber}: radicado duplicado, se omite`);
        } else {
          invalidRows += 1;
          problems.push(
            `fila ${input.rowNumber}: error al importar (${error instanceof Error ? error.message : 'desconocido'})`,
          );
        }
      }
    }
  }

  console.log(`Archivo: ${fileArg}`);
  console.log(
    `Modo: ${apply ? 'APLICAR (--apply)' : 'dry-run (sin cambios; usa --apply para escribir)'}`,
  );
  console.log(
    `Filas: ${records.length}; válidas: ${valid}; importadas: ${apply ? imported : 0}; ` +
      `duplicados por radicado: ${duplicateRadicado}; inválidas: ${invalidRows}; ` +
      `sin correo (placeholder): ${placeholderEmail}; estados desconocidos: ${unknownStatus}; ` +
      `cliente sin resolver: ${unresolvedClient}; tipo sin resolver: ${unresolvedType}.`,
  );
  if (problems.length > 0) {
    console.log('Detalle (primeras 15):');
    for (const problem of problems.slice(0, 15)) console.log(`  - ${problem}`);
  }
} catch (error) {
  console.error('No fue posible importar el histórico', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
