import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { Argon2PasswordHasher } from '../security/password.js';
import { closeDb, db } from './client.js';
import { settings, users } from './schema.js';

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

try {
  await seedAdmin();
  await seedSettings();
  console.log('Semilla completada.');
} catch (error) {
  console.error('No fue posible ejecutar la semilla', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
