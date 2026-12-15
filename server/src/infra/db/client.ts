import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import { env } from '../../config/env.js';
import * as schema from './schema.js';

const databaseUrl = new URL(env.DATABASE_URL);

export const pool = mysql.createPool({
  host: databaseUrl.hostname,
  port: Number(databaseUrl.port || 3306),
  user: decodeURIComponent(databaseUrl.username),
  password: decodeURIComponent(databaseUrl.password),
  database: databaseUrl.pathname.replace(/^\//, ''),
  connectionLimit: 10,
  waitForConnections: true,
  queueLimit: 0,
  timezone: 'Z',
  charset: 'utf8mb4',
});

// La aplicación persiste fechas en UTC (timezone: 'Z'). Fijamos también la
// sesión del servidor en UTC para que NOW()/CURRENT_TIMESTAMP y las funciones
// de fecha de SQL coincidan con las fechas de la app, sin importar la zona
// horaria del host o del contenedor.
pool.on('connection', (connection) => {
  connection.query("SET SESSION time_zone = '+00:00'");
});

export const db = drizzle(pool, { schema, mode: 'default' });

export type Database = typeof db;

export async function checkDatabase(): Promise<void> {
  await pool.query('SELECT 1');
}

export async function closeDb(): Promise<void> {
  await pool.end();
}
