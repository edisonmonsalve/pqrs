import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { Argon2PasswordHasher } from '../security/password.js';
import { closeDb, db } from './client.js';
import { clients, pqrTypes, settings, slaRules, users } from './schema.js';

const DEFAULT_SETTINGS: ReadonlyArray<readonly [string, unknown]> = [
  ['internal_goal_days', 2],
  ['alert_thresholds', [70, 100]],
  ['radicado_format', '{prefix}-{year}-{seq:6}'],
  ['timezone', 'America/Bogota'],
];

async function seedAdmin(): Promise<void> {
  const email = env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'Define SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD para crear el usuario administrador inicial',
    );
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing.length > 0) {
    console.log(`El administrador ${email} ya existe; no se modifica.`);
    return;
  }

  await db.insert(users).values({
    id: randomUUID(),
    email,
    passwordHash: await new Argon2PasswordHasher().hash(password),
    fullName: 'Administrador Discol',
    role: 'ADMINISTRADOR',
    active: true,
  });

  console.log(`Administrador inicial creado: ${email}`);
}

async function seedSettings(): Promise<void> {
  for (const [key, value] of DEFAULT_SETTINGS) {
    const existing = await db
      .select({ key: settings.key })
      .from(settings)
      .where(eq(settings.key, key))
      .limit(1);

    if (existing.length === 0) {
      await db.insert(settings).values({ key, valueJson: value });
      console.log(`Configuración inicial creada: ${key}`);
    }
  }
}

// Datos de referencia provisionales hasta validarlos con Discol (decisiones 1-2 de la revisión).
const DEFAULT_CLIENTS: ReadonlyArray<readonly [string, string]> = [
  ['ACU', 'Acuacar'],
  ['SUR', 'Surtigas'],
];

const DEFAULT_PQR_TYPES: ReadonlyArray<readonly [string, string]> = [
  ['PET', 'Petición'],
  ['QUE', 'Queja'],
  ['REC', 'Reclamo'],
  ['SUG', 'Sugerencia'],
  ['DEN', 'Denuncia'],
];

async function seedReferenceData(): Promise<void> {
  const clientIds = new Map<string, string>();

  for (const [code, name] of DEFAULT_CLIENTS) {
    const existing = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.code, code))
      .limit(1);
    const id = existing[0]?.id ?? randomUUID();
    if (existing.length === 0) {
      await db.insert(clients).values({ id, name, code });
      console.log(`Cliente inicial creado: ${name} (${code})`);
    }
    clientIds.set(code, id);
  }

  const typeIds = new Map<string, string>();

  for (const [code, name] of DEFAULT_PQR_TYPES) {
    const existing = await db
      .select({ id: pqrTypes.id })
      .from(pqrTypes)
      .where(eq(pqrTypes.code, code))
      .limit(1);
    const id = existing[0]?.id ?? randomUUID();
    if (existing.length === 0) {
      await db.insert(pqrTypes).values({ id, name, code });
      console.log(`Tipo de PQR inicial creado: ${name} (${code})`);
    }
    typeIds.set(code, id);
  }

  // Regla SLA provisional: 15 días hábiles, meta interna de 2 días (parámetro de settings).
  for (const clientId of clientIds.values()) {
    for (const pqrTypeId of typeIds.values()) {
      const existing = await db
        .select({ id: slaRules.id })
        .from(slaRules)
        .where(
          and(
            eq(slaRules.clientId, clientId),
            eq(slaRules.pqrTypeId, pqrTypeId),
            eq(slaRules.validFrom, '2026-01-01'),
          ),
        )
        .limit(1);
      if (existing.length === 0) {
        await db.insert(slaRules).values({
          id: randomUUID(),
          clientId,
          pqrTypeId,
          businessDays: 15,
          internalGoalDays: 2,
          validFrom: '2026-01-01',
        });
      }
    }
  }
  console.log('Reglas SLA provisionales verificadas (15 días hábiles).');
}

try {
  await seedAdmin();
  await seedSettings();
  await seedReferenceData();
  console.log('Semilla completada.');
} catch (error) {
  console.error('No fue posible ejecutar la semilla', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
