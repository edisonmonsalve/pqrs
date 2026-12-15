import type { AuthUser } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import type { AuditEventInput, AuditWriter } from '../audit/audit.types.js';
import type {
  CreateResponseTemplateData,
  ResponseTemplateRecord,
  TemplateRepository,
  UpdateResponseTemplateData,
} from './template.types.js';
import { TemplateService } from './template.service.js';

const ACTOR_ID = '99999999-9999-4999-8999-999999999999';
const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const TYPE_ID = '22222222-2222-4222-8222-222222222222';

const actor: AuthUser = {
  id: ACTOR_ID,
  email: 'admin@discol.test',
  fullName: 'Administrador',
  role: 'ADMINISTRADOR',
  active: true,
  permissions: ['admin:templates'],
};

class FakeTemplates implements TemplateRepository {
  readonly templates = new Map<string, ResponseTemplateRecord>();
  readonly clientIds = new Set<string>([CLIENT_ID]);
  readonly typeIds = new Set<string>([TYPE_ID]);

  async findClientById(id: string): Promise<{ id: string } | null> {
    return this.clientIds.has(id) ? { id } : null;
  }

  async findPqrTypeById(id: string): Promise<{ id: string } | null> {
    return this.typeIds.has(id) ? { id } : null;
  }

  async list(): Promise<ResponseTemplateRecord[]> {
    return [...this.templates.values()];
  }

  async findById(id: string): Promise<ResponseTemplateRecord | null> {
    return this.templates.get(id) ?? null;
  }

  async create(data: CreateResponseTemplateData): Promise<ResponseTemplateRecord> {
    const now = new Date('2026-01-15T12:00:00.000Z');
    const record: ResponseTemplateRecord = {
      id: data.id,
      clientId: data.clientId,
      clientName: data.clientId ? 'Acuacar' : null,
      clientCode: data.clientId ? 'ACU' : null,
      pqrTypeId: data.pqrTypeId,
      pqrTypeName: data.pqrTypeId ? 'Petición' : null,
      pqrTypeCode: data.pqrTypeId ? 'PET' : null,
      name: data.name,
      subject: data.subject,
      body: data.body,
      active: data.active,
      createdAt: now,
      updatedAt: now,
    };
    this.templates.set(record.id, record);
    return record;
  }

  async update(
    id: string,
    data: UpdateResponseTemplateData,
  ): Promise<ResponseTemplateRecord | null> {
    const current = this.templates.get(id);
    if (!current) return null;
    const updated: ResponseTemplateRecord = {
      ...current,
      ...data,
      clientName:
        data.clientId !== undefined ? (data.clientId ? 'Acuacar' : null) : current.clientName,
      clientCode: data.clientId !== undefined ? (data.clientId ? 'ACU' : null) : current.clientCode,
      pqrTypeName:
        data.pqrTypeId !== undefined ? (data.pqrTypeId ? 'Petición' : null) : current.pqrTypeName,
      pqrTypeCode:
        data.pqrTypeId !== undefined ? (data.pqrTypeId ? 'PET' : null) : current.pqrTypeCode,
      updatedAt: new Date('2026-01-16T12:00:00.000Z'),
    };
    this.templates.set(id, updated);
    return updated;
  }
}

class FakeAudit implements AuditWriter {
  readonly events: AuditEventInput[] = [];

  async record(event: AuditEventInput): Promise<void> {
    this.events.push(event);
  }
}

function makeService() {
  const repository = new FakeTemplates();
  const audit = new FakeAudit();
  const service = new TemplateService({ templates: repository, audit });
  return { service, repository, audit };
}

describe('TemplateService (RF-19)', () => {
  it('creates a scoped template active by default and audits it', async () => {
    const { service, audit } = makeService();

    const created = await service.create(
      {
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        name: 'Respuesta a petición',
        subject: 'Respuesta a su solicitud {{radicado}}',
        body: 'Hola {{nombre}}...',
      },
      actor,
      { requestId: 'req-1' },
    );

    expect(created.active).toBe(true);
    expect(created.clientName).toBe('Acuacar');
    expect(created.pqrTypeCode).toBe('PET');
    expect(audit.events.at(-1)?.action).toBe('RESPONSE_TEMPLATE_CREATED');
  });

  it('creates generic templates with null scope', async () => {
    const { service } = makeService();

    const created = await service.create(
      {
        name: 'Acuse genérico',
        subject: 'Recibimos su solicitud',
        body: 'Gracias por escribirnos.',
      },
      actor,
      {},
    );

    expect(created.clientId).toBeNull();
    expect(created.pqrTypeId).toBeNull();
    expect(created.clientName).toBeNull();
  });

  it('rejects unknown clients, types and variables on create', async () => {
    const { service } = makeService();
    const base = { name: 'Plantilla', subject: 'Asunto válido', body: 'Cuerpo válido' };

    await expect(
      service.create({ ...base, clientId: '00000000-0000-4000-8000-000000000000' }, actor, {}),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      service.create({ ...base, pqrTypeId: '00000000-0000-4000-8000-000000000000' }, actor, {}),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      service.create({ ...base, body: 'Contrato {{contrato}}' }, actor, {}),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('updates fields, clears scope with null and deactivates with audit', async () => {
    const { service, audit } = makeService();
    const created = await service.create(
      {
        clientId: CLIENT_ID,
        name: 'Plantilla',
        subject: 'Asunto válido',
        body: 'Cuerpo válido',
      },
      actor,
      {},
    );

    const updated = await service.update(created.id, { clientId: null, active: false }, actor, {});

    expect(updated.clientId).toBeNull();
    expect(updated.clientName).toBeNull();
    expect(updated.active).toBe(false);
    const event = audit.events.at(-1);
    expect(event?.action).toBe('RESPONSE_TEMPLATE_UPDATED');
    expect(event?.before).toMatchObject({ clientId: CLIENT_ID, active: true });
    expect(event?.after).toMatchObject({ clientId: null, active: false });
  });

  it('rejects updates to unknown templates or with unknown variables', async () => {
    const { service } = makeService();
    const created = await service.create(
      { name: 'Plantilla', subject: 'Asunto válido', body: 'Cuerpo válido' },
      actor,
      {},
    );

    await expect(
      service.update('00000000-0000-4000-8000-000000000000', { active: false }, actor, {}),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      service.update(created.id, { body: 'Valor {{otro}}' }, actor, {}),
    ).rejects.toMatchObject({ status: 400 });
  });
});
