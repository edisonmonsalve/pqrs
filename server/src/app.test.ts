import type { AuthUser } from '@pqr/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { unauthorized } from './infra/http/errors.js';
import type { AuthService } from './modules/auth/auth.service.js';
import type { CaseService } from './modules/cases/case.service.js';
import type { MailIngestService } from './modules/mail-ingest/mail-ingest.service.js';
import type { AuditReader } from './modules/audit/audit.reader.js';
import type { ReportService } from './modules/reports/report.service.js';
import type { TemplateService } from './modules/templates/template.service.js';
import type { TermService } from './modules/terms/term.service.js';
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

function makeApp(
  principal: AuthUser | null = admin,
  termService: Partial<TermService> = {},
  templateService: Partial<TemplateService> = {},
  reportService: Partial<ReportService> = {},
  auditReader: Partial<AuditReader> = {},
  caseService: Partial<CaseService> = {},
) {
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
    caseService: caseService as CaseService,
    termService: termService as TermService,
    templateService: templateService as TemplateService,
    reportService: reportService as ReportService,
    auditReader: auditReader as AuditReader,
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

  it('protects catalog administration routes by permission', async () => {
    const response = await request(makeApp(auxiliar))
      .get('/api/v1/terms/clients')
      .set('Authorization', 'Bearer valid-token');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('AUTH_FORBIDDEN');
  });

  it('validates catalog ids, bodies and queries before calling the service', async () => {
    const catalogAdmin: AuthUser = {
      ...admin,
      permissions: ['admin:clients', 'admin:types', 'admin:sla', 'admin:holidays'],
    };
    const app = makeApp(catalogAdmin);

    const invalidId = await request(app)
      .patch('/api/v1/terms/clients/no-es-un-uuid')
      .set('Authorization', 'Bearer valid-token')
      .send({ name: 'Cliente válido' });
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const invalidSla = await request(app)
      .post('/api/v1/terms/sla-rules')
      .set('Authorization', 'Bearer valid-token')
      .send({
        clientId: '11111111-1111-4111-8111-111111111111',
        pqrTypeId: '22222222-2222-4222-8222-222222222222',
        businessDays: 5,
        internalGoalDays: 5,
        validFrom: '2026-01-01',
      });
    expect(invalidSla.status).toBe(400);
    expect(invalidSla.body.error.code).toBe('VALIDATION_ERROR');

    const invalidYear = await request(app)
      .get('/api/v1/terms/holidays?year=1800')
      .set('Authorization', 'Bearer valid-token');
    expect(invalidYear.status).toBe(400);
    expect(invalidYear.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lists catalog data for an authorized administrator', async () => {
    const catalogAdmin: AuthUser = { ...admin, permissions: ['admin:clients'] };
    const response = await request(
      makeApp(catalogAdmin, {
        listClients: async () => [],
      }),
    )
      .get('/api/v1/terms/clients')
      .set('Authorization', 'Bearer valid-token');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: [] });
  });

  it('lets an SLA administrator read clients and PQR types for rule forms', async () => {
    const slaAdmin: AuthUser = { ...admin, permissions: ['admin:sla'] };
    const app = makeApp(slaAdmin, {
      listClients: async () => [],
      listPqrTypes: async () => [],
    });

    const clients = await request(app)
      .get('/api/v1/terms/clients')
      .set('Authorization', 'Bearer valid-token');
    expect(clients.status).toBe(200);

    const types = await request(app)
      .get('/api/v1/terms/pqr-types')
      .set('Authorization', 'Bearer valid-token');
    expect(types.status).toBe(200);

    const createClient = await request(app)
      .post('/api/v1/terms/clients')
      .set('Authorization', 'Bearer valid-token')
      .send({ name: 'Cliente', code: 'CLI' });
    expect(createClient.status).toBe(403);
  });

  it('protects response template administration and validates variables', async () => {
    const forbiddenResponse = await request(makeApp(auxiliar))
      .get('/api/v1/templates')
      .set('Authorization', 'Bearer valid-token');
    expect(forbiddenResponse.status).toBe(403);
    expect(forbiddenResponse.body.error.code).toBe('AUTH_FORBIDDEN');

    const templateAdmin: AuthUser = { ...admin, permissions: ['admin:templates'] };
    const app = makeApp(templateAdmin);

    const unknownVariable = await request(app)
      .post('/api/v1/templates')
      .set('Authorization', 'Bearer valid-token')
      .send({
        name: 'Plantilla inválida',
        subject: 'Asunto de prueba',
        body: 'Su contrato es {{contrato}}',
      });
    expect(unknownVariable.status).toBe(400);
    expect(unknownVariable.body.error.code).toBe('VALIDATION_ERROR');

    const listed = await request(makeApp(templateAdmin, {}, { list: async () => [] }))
      .get('/api/v1/templates')
      .set('Authorization', 'Bearer valid-token');
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual({ data: [] });
  });

  it('protects the report summary and validates the period', async () => {
    const forbiddenResponse = await request(makeApp(auxiliar))
      .get('/api/v1/reports/summary')
      .set('Authorization', 'Bearer valid-token');
    // auxiliar en esta suite solo tiene cases:read: sin reports:read no pasa.
    expect(forbiddenResponse.status).toBe(403);

    const reporter: AuthUser = { ...admin, permissions: ['reports:read'] };
    const invalidPeriod = await request(makeApp(reporter))
      .get('/api/v1/reports/summary?from=2026-02-01&to=2026-01-01')
      .set('Authorization', 'Bearer valid-token');
    expect(invalidPeriod.status).toBe(400);
    expect(invalidPeriod.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('downloads the monthly report as XLSX for authorized reporters', async () => {
    const reporter: AuthUser = { ...admin, permissions: ['reports:read'] };
    const app = makeApp(reporter, {}, {}, {
      summary: async () => ({
        period: { from: '2026-12-01', to: '2026-12-15' },
      }),
      toMonthlyWorkbook: async () => Buffer.from('PK-fake-xlsx'),
    } as unknown as Partial<ReportService>);

    const response = await request(app)
      .get('/api/v1/reports/monthly.xlsx?from=2026-12-01&to=2026-12-15')
      .set('Authorization', 'Bearer valid-token')
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(response.headers['content-disposition']).toContain(
      'informe-discol_2026-12-01_2026-12-15.xlsx',
    );
    expect(response.body.toString('latin1')).toContain('PK-fake-xlsx');
  });

  it('protects the audit viewer and paginates events for auditors', async () => {
    const forbiddenResponse = await request(makeApp(auxiliar))
      .get('/api/v1/audit-events')
      .set('Authorization', 'Bearer valid-token');
    expect(forbiddenResponse.status).toBe(403);

    const auditor: AuthUser = { ...admin, permissions: ['audit:read'] };
    const response = await request(
      makeApp(
        auditor,
        {},
        {},
        {},
        {
          list: async () => ({
            items: [
              {
                id: 1,
                actorUserId: admin.id,
                actorName: 'Administrador',
                actorRole: 'ADMINISTRADOR',
                action: 'CASE_CLASSIFIED',
                entityType: 'case',
                entityId: 'case-1',
                before: null,
                after: { radicado: 'ACU-2026-000001' },
                ip: null,
                userAgent: null,
                requestId: 'req-1',
                occurredAt: '2026-01-15T12:00:00.000Z',
              },
            ],
            total: 1,
          }),
        },
      ),
    )
      .get('/api/v1/audit-events?page=1&pageSize=20')
      .set('Authorization', 'Bearer valid-token');

    expect(response.status).toBe(200);
    expect(response.body.data[0].action).toBe('CASE_CLASSIFIED');
    expect(response.body.meta).toMatchObject({ total: 1, totalPages: 1 });
  });

  it('uploads a response attachment as multipart and rejects missing files', async () => {
    const replier: AuthUser = { ...admin, permissions: ['cases:reply'] };
    const caseId = '11111111-1111-4111-8111-111111111111';
    const app = makeApp(
      replier,
      {},
      {},
      {},
      {},
      {
        detail: async () => ({}),
        storeResponseUpload: async () => ({
          storageKey: 'blobs/ab/abc123',
          filename: 'soporte.pdf',
          contentType: 'application/pdf',
          sizeBytes: 4,
        }),
      },
    );

    const uploaded = await request(app)
      .post(`/api/v1/cases/${caseId}/response-attachments`)
      .set('Authorization', 'Bearer valid-token')
      .attach('file', Buffer.from('data'), {
        filename: 'soporte.pdf',
        contentType: 'application/pdf',
      });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data).toMatchObject({ storageKey: 'blobs/ab/abc123', sizeBytes: 4 });

    const missing = await request(app)
      .post(`/api/v1/cases/${caseId}/response-attachments`)
      .set('Authorization', 'Bearer valid-token');
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('protects classification params administration', async () => {
    const forbiddenResponse = await request(makeApp(auxiliar))
      .get('/api/v1/cases/classification-params')
      .set('Authorization', 'Bearer valid-token');
    expect(forbiddenResponse.status).toBe(403);
  });
});
