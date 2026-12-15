import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

loadEnv({
  path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../.env')],
  quiet: true,
});

const booleanFromEnv = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const booleanTrueFromEnv = z
  .enum(['true', 'false'])
  .default('true')
  .transform((value) => value === 'true');

const optionalFromEnv = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema.optional(),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatoria'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
  JWT_ISSUER: z.string().min(1).default('pqr-discol'),
  JWT_AUDIENCE: z.string().min(1).default('pqr-discol-web'),
  ACCESS_TOKEN_TTL: z
    .string()
    .regex(/^\d+(s|m|h|d)$/, 'ACCESS_TOKEN_TTL debe usar s, m, h o d')
    .default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  COOKIE_SECURE: booleanFromEnv,
  TRUST_PROXY: booleanFromEnv,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SEED_ADMIN_EMAIL: optionalFromEnv(z.string().email()),
  SEED_ADMIN_PASSWORD: optionalFromEnv(z.string().min(8).max(128)),
  // Ingesta IMAP (opcional): sin host/usuario/clave el endpoint responde 409.
  IMAP_HOST: optionalFromEnv(z.string().trim().min(1)),
  IMAP_PORT: z.coerce.number().int().positive().max(65535).default(993),
  IMAP_SECURE: booleanTrueFromEnv,
  IMAP_USER: optionalFromEnv(z.string().trim().min(1)),
  IMAP_PASSWORD: optionalFromEnv(z.string().min(1)),
  IMAP_MAILBOX_EMAIL: optionalFromEnv(z.string().email()),
  IMAP_MAX_MESSAGES_PER_RUN: optionalFromEnv(z.coerce.number().int().min(1).max(1000)).default(100),
  // Worker programado de ingesta (ADR-012): opt-in, apagado por defecto.
  IMAP_WORKER_ENABLED: booleanFromEnv,
  IMAP_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(86_400).default(120),
  // Envío SMTP (opcional): sin host y remitente, enviar una respuesta responde 409.
  // SMTP_SECURE=true usa TLS implícito (puerto 465); false usa STARTTLS o texto plano (587 / Mailpit 1025).
  SMTP_HOST: optionalFromEnv(z.string().trim().min(1)),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(465),
  SMTP_SECURE: booleanTrueFromEnv,
  SMTP_USER: optionalFromEnv(z.string().trim().min(1)),
  SMTP_PASSWORD: optionalFromEnv(z.string().min(1)),
  SMTP_FROM: optionalFromEnv(z.string().trim().min(3)),
  UPLOAD_DIR: optionalFromEnv(z.string().trim().min(1)),
});

const parsed = envSchema.parse(process.env);

export const env = {
  ...parsed,
  CORS_ORIGINS: parsed.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};
