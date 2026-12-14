import { migrate } from 'drizzle-orm/mysql2/migrator';
import { resolve } from 'node:path';
import { closeDb, db } from './client.js';

const migrationsFolder = resolve(process.cwd(), 'drizzle');

try {
  await migrate(db, { migrationsFolder });
  console.log(`Migraciones aplicadas desde ${migrationsFolder}`);
} catch (error) {
  console.error('No fue posible aplicar las migraciones', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
