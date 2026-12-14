import type { AuthUser } from '@pqr/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { unauthorized } from './infra/http/errors.js';
import type { AuthService } from './modules/auth/auth.service.js';
import type { CaseService } from './modules/cases/case.service.js';
import type { MailIngestService } from './modules/mail-ingest/mail-ingest.service.js';
import type { UserService } from './modules/users/user.service.js';

const admin: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'admin@discol.test',
  fullName: 'Administrador',
  role: 'ADMINISTRADOR',
  active: true,
  permissions: ['admin:users'],
};

const auxiliar: AuthUser = {
  ...admin,
  id: '22222222-2222-4222-8222-222222222222',
  email: 'auxiliar@discol.test',
  role: 'AUXILIAR',
  permissions: ['cases:read'],
};

function makeApp(principal: AuthUser | null = admin) {
  const authService = {
    authenticate: async () => {
      if (!principal) {
        throw unauthorized();
      }
      return { user: principal };
    },
  } as unknown as AuthService;

  return createApp({
    authService,
    userService: {} as UserService,
    caseService: {} as CaseService,
    mailIngestService: {} as MailIngestService,
    checkDatabase: async () => undefined,
  });
}

describe('HTTP app', () => {
  it('reports liveness without touching the database', async () => {
    const response = await request(makeApp()).get('/health/live');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
  });

  it('returns a structured 401 when no token is provided', async () => {
    const response = await request(makeApp(null))
      .get('/api/v1/users')
      .set('X-Request-Id', 'req-123');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
    expect(response.body.error.requestId).toBe('req-123');
    expect(response.headers['x-request-id']).toBe('req-123');
  });

  it('returns 403 when the role lacks the permission', async () => {
    const response = await request(makeApp(auxiliar))
      .get('/api/v1/users')
      .set('Authorization', 'Bearer valid-token');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('AUTH_FORBIDDEN');
  });

  it('rejects login from an untrusted origin', async () => {
    const response = await request(makeApp())
      .post('/api/v1/auth/login')
      .set('Origin', 'https://origen-no-permitido.example')
      .send({ email: 'admin@discol.test', password: 'una-clave-larga-123' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('AUTH_FORBIDDEN');
  });

  it('validates the user id before calling the service', async () => {
    const response = await request(makeApp())
      .patch('/api/v1/users/no-es-un-uuid')
      .set('Authorization', 'Bearer valid-token')
      .send({ active: false });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('validates the login body before calling the service', async () => {
    const response = await request(makeApp())
      .post('/api/v1/auth/login')
      .send({ email: 'no-es-un-correo', password: 'corta' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.requestId).toBeTruthy();
  });

  it('returns 404 for unknown routes', async () => {
    const response = await request(makeApp()).get('/api/v1/desconocido');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
