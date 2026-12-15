import { randomUUID } from 'node:crypto';
import { asc, eq, like } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { closeDb, db } from './client.js';
import { caseEvents, caseNotes, caseResponses, cases, clients, pqrTypes, users } from './schema.js';
import { sha256Hex } from '../../modules/mail-ingest/mail-parser.js';

// Prueba de carga RNF-05 (bandeja < 2 s con 10.000 casos) sobre la base local
// o el entorno configurado: siembra casos sintéticos marcados con
// '[LOADTEST]' en el asunto, mide los endpoints clave de la API en caliente
// (p50/p95/máx tras calentamiento) y limpia lo sembrado al terminar.
// Uso: npm run db:load-test -w @pqr/server -- [--count=10000] [--keep] [--base-url=http://localhost:3100]
// Requiere la API corriendo (npm run dev) y SEED_ADMIN_* en el entorno.

const args = process.argv.slice(2);
const countArg = args.find((arg) => arg.startsWith('--count='));
const baseArg = args.find((arg) => arg.startsWith('--base-url='));
const COUNT = countArg ? Math.max(100, Math.trunc(Number(countArg.split('=')[1]))) : 10_000;
const KEEP = args.includes('--keep');
const BASE_URL = (baseArg?.split('=')[1] ?? 'http://localhost:3100').replace(/\/$/, '');
const PREFIX = '[LOADTEST]';
const RADICADO_PREFIX = 'LOADTEST-';
const ITERATIONS = 30;
const WARMUP = 3;
const BUDGET_MS = 2_000;

// RNG determinista para que la siembra sea reproducible entre corridas.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function cleanupSynthetic(): Promise<number> {
  const removed = await db.delete(cases).where(like(cases.subject, `${PREFIX}%`));
  return removed[0]?.affectedRows ?? 0;
}

async function seedCases(): Promise<{ detailCaseId: string; assigneeId: string }> {
  const clientRows = await db.select({ id: clients.id }).from(clients).limit(2);
  const typeRows = await db.select({ id: pqrTypes.id }).from(pqrTypes).limit(5);
  const userRows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'ADMINISTRADOR'))
    .orderBy(asc(users.createdAt))
    .limit(1);
  const admin = userRows[0];
  if (!clientRows[0] || !typeRows[0] || !admin) {
    throw new Error('Faltan catálogos o administrador: ejecuta db:seed antes');
  }

  const rand = mulberry32(20261215);
  const now = Date.now();
  const statuses = [
    'RADICADA',
    'ASIGNADA',
    'EN_GESTION',
    'EN_GESTION',
    'RESPONDIDA',
    'CERRADA',
    'REABIERTA',
  ] as const;

  const caseValues: Array<typeof cases.$inferInsert> = [];
  const eventValues: Array<typeof caseEvents.$inferInsert> = [];
  const noteValues: Array<typeof caseNotes.$inferInsert> = [];
  const responseValues: Array<typeof caseResponses.$inferInsert> = [];

  let detailCaseId = '';

  for (let i = 0; i < COUNT; i += 1) {
    const id = randomUUID();
    if (i === Math.floor(COUNT / 2)) detailCaseId = id;

    const receivedAt = new Date(now - Math.floor(rand() * 180 * 24 * 3600 * 1000) - 3600_000);
    const pending = rand() < 0.25;
    const status = statuses[Math.floor(rand() * statuses.length)]!;
    const client = clientRows[Math.floor(rand() * clientRows.length)]!;
    const pqrType = typeRows[Math.floor(rand() * typeRows.length)]!;
    const assigneeId = rand() < 0.7 ? admin.id : null;
    const year = receivedAt.getUTCFullYear();
    const radicado = pending ? null : `${RADICADO_PREFIX}${year}-${String(i + 1).padStart(6, '0')}`;
    const deadlineAt = pending ? null : new Date(receivedAt.getTime() + 21 * 86400000);
    const internalGoalAt = pending ? null : new Date(receivedAt.getTime() + 13 * 86400000);

    caseValues.push({
      id,
      radicado,
      clientId: pending ? null : client.id,
      pqrTypeId: pending ? null : pqrType.id,
      assigneeId,
      status,
      classificationStatus: pending ? 'PENDING' : 'CLASSIFIED',
      origin: 'MIGRATED',
      subject: `${PREFIX} Caso sintético ${i + 1}`,
      senderEmail: `loadtest${i + 1}@example.com`,
      senderName: `Peticionario ${i + 1}`,
      receivedAt,
      dateHeader: receivedAt,
      deadlineAt,
      internalGoalAt,
      closedAt: status === 'CERRADA' ? new Date(receivedAt.getTime() + 10 * 86400000) : null,
      threadRootHash: sha256Hex(`${RADICADO_PREFIX}${i}`),
      version: 1,
    });

    eventValues.push({
      caseId: id,
      eventType: 'CREATED',
      actorUserId: admin.id,
      actorRole: 'ADMINISTRADOR',
      occurredAt: receivedAt,
      afterJson: { source: 'LOAD_TEST' },
    });

    if (rand() < 0.3) {
      noteValues.push({
        id: randomUUID(),
        caseId: id,
        authorId: admin.id,
        body: `Nota sintética ${i + 1}`,
      });
    }

    if (!pending && (status === 'RESPONDIDA' || status === 'CERRADA') && rand() < 0.8) {
      responseValues.push({
        id: randomUUID(),
        caseId: id,
        authorId: admin.id,
        status: 'SENT',
        subject: `Respuesta sintética ${i + 1}`,
        bodyText: 'Respuesta de prueba de carga.',
        recipientsJson: [`loadtest${i + 1}@example.com`],
        sentAt: new Date(receivedAt.getTime() + 5 * 86400000),
      });
    }
  }

  const chunk = 500;
  for (let start = 0; start < caseValues.length; start += chunk) {
    await db.insert(cases).values(caseValues.slice(start, start + chunk));
  }
  for (let start = 0; start < eventValues.length; start += chunk) {
    await db.insert(caseEvents).values(eventValues.slice(start, start + chunk));
  }
  for (let start = 0; start < noteValues.length; start += chunk) {
    await db.insert(caseNotes).values(noteValues.slice(start, start + chunk));
  }
  for (let start = 0; start < responseValues.length; start += chunk) {
    await db.insert(caseResponses).values(responseValues.slice(start, start + chunk));
  }

  return { detailCaseId, assigneeId: admin.id };
}

interface EndpointResult {
  name: string;
  path: string;
  status: number;
  p50: number;
  p95: number;
  max: number;
  pass: boolean;
}

async function measure(name: string, path: string, token: string): Promise<EndpointResult> {
  const times: number[] = [];
  let lastStatus = 0;

  const runOnce = async () => {
    const started = performance.now();
    const response = await fetch(`${BASE_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    await response.arrayBuffer();
    lastStatus = response.status;
    return performance.now() - started;
  };

  for (let i = 0; i < WARMUP; i += 1) await runOnce();
  for (let i = 0; i < ITERATIONS; i += 1) times.push(await runOnce());

  times.sort((a, b) => a - b);
  const at = (fraction: number) =>
    times[Math.min(times.length - 1, Math.floor(fraction * times.length))]!;
  const p95 = at(0.95);

  return {
    name,
    path,
    status: lastStatus,
    p50: Math.round(at(0.5)),
    p95: Math.round(p95),
    max: Math.round(times[times.length - 1]!),
    pass: lastStatus === 200 && p95 < BUDGET_MS,
  };
}

async function login(): Promise<string> {
  const email = env.SEED_ADMIN_EMAIL;
  const password = env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('Define SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD para la prueba de carga');
  }
  const response = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error(`Login falló con HTTP ${response.status}; ¿está la API en ${BASE_URL}?`);
  }
  const payload = (await response.json()) as { data: { accessToken: string } };
  return payload.data.accessToken;
}

try {
  console.log(`Limpiando siembra anterior (${PREFIX})...`);
  const cleanedBefore = await cleanupSynthetic();
  console.log(`  eliminados: ${cleanedBefore}`);

  console.log(`Sembrando ${COUNT} casos sintéticos...`);
  const seededAt = performance.now();
  const { detailCaseId } = await seedCases();
  console.log(`  siembra en ${Math.round(performance.now() - seededAt)} ms`);

  const token = await login();
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const until = new Date().toISOString().slice(0, 10);

  const endpoints: Array<[string, string]> = [
    ['Bandeja página 1', '/api/v1/cases?page=1&pageSize=20'],
    [
      'Bandeja página profunda',
      `/api/v1/cases?page=${Math.max(1, Math.floor(COUNT / 20))}&pageSize=20`,
    ],
    ['Bandeja riesgo OVERDUE', '/api/v1/cases?page=1&pageSize=20&risk=OVERDUE'],
    ['Bandeja por clasificar', '/api/v1/cases?page=1&pageSize=20&classificationStatus=PENDING'],
    ['Bandeja búsqueda', '/api/v1/cases?page=1&pageSize=20&search=LOADTEST'],
    ['Detalle de caso', `/api/v1/cases/${detailCaseId}`],
    ['Tablero (summary 30d)', `/api/v1/reports/summary?from=${since}&to=${until}`],
    ['Tablero (summary 365d)', '/api/v1/reports/summary'],
  ];

  const results: EndpointResult[] = [];
  for (const [name, path] of endpoints) {
    const result = await measure(name, path, token);
    results.push(result);
    console.log(
      `${result.pass ? 'PASS' : 'FAIL'}  ${name}: HTTP ${result.status} p50=${result.p50}ms p95=${result.p95}ms max=${result.max}ms (presupuesto p95 < ${BUDGET_MS}ms)`,
    );
  }

  if (!KEEP) {
    const removed = await cleanupSynthetic();
    console.log(`Limpieza: ${removed} casos sintéticos eliminados.`);
  } else {
    console.log(`--keep: quedan ${COUNT} casos sintéticos con asunto '${PREFIX}...'.`);
  }

  const failed = results.filter((result) => !result.pass);
  if (failed.length > 0) {
    console.error(`FALLARON ${failed.length} endpoints: ${failed.map((r) => r.name).join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log('Todos los endpoints bajo presupuesto.');
  }
} catch (error) {
  console.error('Prueba de carga falló', error);
  process.exitCode = 1;
  if (!KEEP) {
    try {
      const removed = await cleanupSynthetic();
      console.log(`Limpieza tras error: ${removed} eliminados.`);
    } catch {
      // La limpieza de emergencia no debe enmascarar el error original.
    }
  }
} finally {
  await closeDb();
}
