import type { AuthUser, ClientDto, PqrTypeDto } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import type { AuditEventInput, AuditWriter } from '../audit/audit.types.js';
import type {
  CreateClientData,
  CreateHolidayData,
  CreatePqrTypeData,
  CreateSlaRuleData,
  HolidayRecord,
  SlaOverlapParams,
  SlaRuleRecord,
  TermRepository,
  UpdateClientData,
  UpdatePqrTypeData,
  UpdateSlaRuleData,
} from './term.types.js';
import { TermService } from './term.service.js';

const ACTOR_ID = '99999999-9999-4999-8999-999999999999';
const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const TYPE_ID = '22222222-2222-4222-8222-222222222222';

const actor: AuthUser = {
  id: ACTOR_ID,
  email: 'admin@discol.test',
  fullName: 'Administrador',
  role: 'ADMINISTRADOR',
  active: true,
  permissions: ['admin:clients', 'admin:types', 'admin:sla', 'admin:holidays'],
};

function makeClient(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: CLIENT_ID,
    name: 'Acuacar',
    code: 'ACU',
    radicadoFormat: '{prefix}-{year}-{seq:6}',
    active: true,
    ...overrides,
  };
}

function makePqrType(overrides: Partial<PqrTypeDto> = {}): PqrTypeDto {
  return {
    id: TYPE_ID,
    code: 'PET',
    name: 'Petición',
    description: null,
    active: true,
    ...overrides,
  };
}

class FakeTerms implements TermRepository {
  readonly clients = new Map<string, ClientDto>();
  readonly pqrTypes = new Map<string, PqrTypeDto>();
  readonly slaRules = new Map<string, SlaRuleRecord>();
  readonly holidays = new Map<string, HolidayRecord>();
  private seq = 0;

  async findClientById(id: string): Promise<ClientDto | null> {
    return this.clients.get(id) ?? null;
  }

  async findClientByCode(code: string): Promise<ClientDto | null> {
    return [...this.clients.values()].find((client) => client.code === code) ?? null;
  }

  async listClients(): Promise<ClientDto[]> {
    return [...this.clients.values()];
  }

  async createClient(data: CreateClientData): Promise<ClientDto> {
    const client = makeClient({
      id: data.id,
      name: data.name,
      code: data.code,
      radicadoFormat: data.radicadoFormat,
    });
    this.clients.set(client.id, client);
    return client;
  }

  async updateClient(id: string, data: UpdateClientData): Promise<ClientDto | null> {
    const current = this.clients.get(id);
    if (!current) return null;
    const updated = { ...current, ...data };
    this.clients.set(id, updated);
    return updated;
  }

  async findPqrTypeById(id: string): Promise<PqrTypeDto | null> {
    return this.pqrTypes.get(id) ?? null;
  }

  async findPqrTypeByCode(code: string): Promise<PqrTypeDto | null> {
    return [...this.pqrTypes.values()].find((type) => type.code === code) ?? null;
  }

  async listPqrTypes(): Promise<PqrTypeDto[]> {
    return [...this.pqrTypes.values()];
  }

  async createPqrType(data: CreatePqrTypeData): Promise<PqrTypeDto> {
    const type = makePqrType({
      id: data.id,
      code: data.code,
      name: data.name,
      description: data.description,
    });
    this.pqrTypes.set(type.id, type);
    return type;
  }

  async updatePqrType(id: string, data: UpdatePqrTypeData): Promise<PqrTypeDto | null> {
    const current = this.pqrTypes.get(id);
    if (!current) return null;
    const updated = { ...current, ...data };
    this.pqrTypes.set(id, updated);
    return updated;
  }

  private withNames(
    record: Omit<SlaRuleRecord, 'clientName' | 'clientCode' | 'pqrTypeName' | 'pqrTypeCode'>,
  ): SlaRuleRecord {
    const client = this.clients.get(record.clientId);
    const pqrType = this.pqrTypes.get(record.pqrTypeId);
    return {
      ...record,
      clientName: client?.name ?? 'Cliente',
      clientCode: client?.code ?? '',
      pqrTypeName: pqrType?.name ?? 'Tipo',
      pqrTypeCode: pqrType?.code ?? '',
    };
  }

  async listSlaRules(): Promise<SlaRuleRecord[]> {
    return [...this.slaRules.values()];
  }

  async findSlaRuleById(id: string): Promise<SlaRuleRecord | null> {
    return this.slaRules.get(id) ?? null;
  }

  async findOverlappingSlaRule(params: SlaOverlapParams): Promise<{ id: string } | null> {
    const match = [...this.slaRules.values()].find((rule) => {
      if (!rule.active) return false;
      if (rule.id === params.excludeId) return false;
      if (rule.clientId !== params.clientId || rule.pqrTypeId !== params.pqrTypeId) return false;
      const endsAfterStart = rule.validTo === null || rule.validTo >= params.validFrom;
      const startsBeforeEnd = params.validTo === null || rule.validFrom <= params.validTo;
      return endsAfterStart && startsBeforeEnd;
    });
    return match ? { id: match.id } : null;
  }

  async createSlaRule(data: CreateSlaRuleData): Promise<SlaRuleRecord> {
    const now = new Date('2026-01-15T12:00:00.000Z');
    const record = this.withNames({
      id: data.id,
      clientId: data.clientId,
      pqrTypeId: data.pqrTypeId,
      businessDays: data.businessDays,
      internalGoalDays: data.internalGoalDays,
      validFrom: data.validFrom,
      validTo: data.validTo,
      active: data.active,
      createdAt: now,
      updatedAt: now,
    });
    this.slaRules.set(record.id, record);
    return record;
  }

  async updateSlaRule(id: string, data: UpdateSlaRuleData): Promise<SlaRuleRecord | null> {
    const current = this.slaRules.get(id);
    if (!current) return null;
    const updated = this.withNames({
      ...current,
      ...data,
      updatedAt: new Date('2026-01-16T12:00:00.000Z'),
    });
    this.slaRules.set(id, updated);
    return updated;
  }

  async listHolidays(year?: number): Promise<HolidayRecord[]> {
    return [...this.holidays.values()].filter(
      (holiday) => year === undefined || holiday.year === year,
    );
  }

  async findHolidayByDate(date: string): Promise<HolidayRecord | null> {
    return this.holidays.get(date) ?? null;
  }

  async createHoliday(data: CreateHolidayData): Promise<HolidayRecord> {
    this.seq += 1;
    const record: HolidayRecord = {
      date: data.date,
      name: data.name,
      year: data.year,
      createdAt: new Date(`2026-01-0${Math.min(this.seq, 9)}T12:00:00.000Z`),
    };
    this.holidays.set(record.date, record);
    return record;
  }

  async updateHolidayName(date: string, name: string): Promise<HolidayRecord | null> {
    const current = this.holidays.get(date);
    if (!current) return null;
    const updated = { ...current, name };
    this.holidays.set(date, updated);
    return updated;
  }

  async deleteHoliday(date: string): Promise<void> {
    this.holidays.delete(date);
  }
}

class FakeAudit implements AuditWriter {
  readonly events: AuditEventInput[] = [];

  async record(event: AuditEventInput): Promise<void> {
    this.events.push(event);
  }
}

function makeService() {
  const terms = new FakeTerms();
  const audit = new FakeAudit();
  terms.clients.set(CLIENT_ID, makeClient());
  terms.pqrTypes.set(TYPE_ID, makePqrType());
  const service = new TermService({ terms, audit });
  return { service, terms, audit };
}

describe('TermService (RF-12)', () => {
  it('creates and updates clients with before/after audit', async () => {
    const { service, audit } = makeService();

    const created = await service.createClient({ name: 'Surtigas', code: 'SUR' }, actor, {
      requestId: 'req-1',
    });
    expect(created.code).toBe('SUR');
    expect(created.active).toBe(true);
    expect(created.radicadoFormat).toBe('{prefix}-{year}-{seq:6}');
    expect(audit.events.at(-1)?.action).toBe('CLIENT_CREATED');

    const updated = await service.updateClient(
      created.id,
      { name: 'Surtigas S.A. E.S.P.', active: false },
      actor,
      { requestId: 'req-2' },
    );
    expect(updated.name).toBe('Surtigas S.A. E.S.P.');
    expect(updated.active).toBe(false);
    const event = audit.events.at(-1);
    expect(event?.action).toBe('CLIENT_UPDATED');
    expect(event?.before).toMatchObject({ name: 'Surtigas', active: true });
    expect(event?.after).toMatchObject({ name: 'Surtigas S.A. E.S.P.', active: false });
  });

  it('rejects duplicate client codes and missing clients', async () => {
    const { service } = makeService();

    await expect(
      service.createClient({ name: 'Duplicado', code: 'ACU' }, actor, {}),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    await expect(
      service.updateClient('00000000-0000-4000-8000-000000000000', { active: false }, actor, {}),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const other = await service.createClient({ name: 'Otro', code: 'OTR' }, actor, {});
    await expect(service.updateClient(other.id, { code: 'ACU' }, actor, {})).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
  });

  it('creates and updates PQR types normalizing empty descriptions', async () => {
    const { service, audit } = makeService();

    const created = await service.createPqrType(
      { code: 'QUE', name: 'Queja', description: '   ' },
      actor,
      {},
    );
    expect(created.description).toBeNull();
    expect(audit.events.at(-1)?.action).toBe('PQR_TYPE_CREATED');

    const updated = await service.updatePqrType(
      created.id,
      { description: ' Reclamo formal ', active: false },
      actor,
      {},
    );
    expect(updated.description).toBe('Reclamo formal');
    expect(updated.active).toBe(false);
    expect(audit.events.at(-1)?.action).toBe('PQR_TYPE_UPDATED');

    await expect(
      service.createPqrType({ code: 'PET', name: 'Duplicado' }, actor, {}),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('validates SLA rules, rejects overlapping active ranges and audits changes', async () => {
    const { service, audit } = makeService();

    await expect(
      service.createSlaRule(
        {
          clientId: CLIENT_ID,
          pqrTypeId: TYPE_ID,
          businessDays: 15,
          internalGoalDays: 15,
          validFrom: '2026-01-01',
        },
        actor,
        {},
      ),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    const rule = await service.createSlaRule(
      {
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        businessDays: 15,
        internalGoalDays: 2,
        validFrom: '2026-01-01',
      },
      actor,
      {},
    );
    expect(rule.clientName).toBe('Acuacar');
    expect(rule.pqrTypeCode).toBe('PET');
    expect(rule.validTo).toBeNull();
    expect(audit.events.at(-1)?.action).toBe('SLA_RULE_CREATED');

    await expect(
      service.createSlaRule(
        {
          clientId: CLIENT_ID,
          pqrTypeId: TYPE_ID,
          businessDays: 15,
          internalGoalDays: 2,
          validFrom: '2026-06-01',
        },
        actor,
        {},
      ),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      service.updateSlaRule(rule.id, { businessDays: 2, internalGoalDays: 2 }, actor, {}),
    ).rejects.toMatchObject({ status: 400 });

    const updated = await service.updateSlaRule(
      rule.id,
      { businessDays: 20, internalGoalDays: 3 },
      actor,
      {},
    );
    expect(updated.businessDays).toBe(20);
    expect(updated.internalGoalDays).toBe(3);
    const event = audit.events.at(-1);
    expect(event?.action).toBe('SLA_RULE_UPDATED');
    expect(event?.before).toMatchObject({ businessDays: 15, internalGoalDays: 2 });
    expect(event?.after).toMatchObject({ businessDays: 20, internalGoalDays: 3 });

    // Una regla inactiva no bloquea la vigencia ni puede activarse si se superpone.
    const inactive = await service.createSlaRule(
      {
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        businessDays: 10,
        internalGoalDays: 1,
        validFrom: '2026-06-01',
        active: false,
      },
      actor,
      {},
    );
    expect(inactive.active).toBe(false);
    await expect(
      service.updateSlaRule(inactive.id, { active: true }, actor, {}),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('rejects SLA rules for unknown clients or types and unknown rules', async () => {
    const { service } = makeService();

    await expect(
      service.createSlaRule(
        {
          clientId: '00000000-0000-4000-8000-000000000000',
          pqrTypeId: TYPE_ID,
          businessDays: 15,
          internalGoalDays: 2,
          validFrom: '2026-01-01',
        },
        actor,
        {},
      ),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      service.createSlaRule(
        {
          clientId: CLIENT_ID,
          pqrTypeId: '00000000-0000-4000-8000-000000000000',
          businessDays: 15,
          internalGoalDays: 2,
          validFrom: '2026-01-01',
        },
        actor,
        {},
      ),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      service.updateSlaRule('00000000-0000-4000-8000-000000000000', { active: false }, actor, {}),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('manages holidays: create, update, delete, duplicate and import', async () => {
    const { service, terms, audit } = makeService();

    const created = await service.createHoliday(
      { date: '2026-01-01', name: 'Año Nuevo' },
      actor,
      {},
    );
    expect(created.year).toBe(2026);
    expect(audit.events.at(-1)?.action).toBe('HOLIDAY_CREATED');

    await expect(
      service.createHoliday({ date: '2026-01-01', name: 'Repetido' }, actor, {}),
    ).rejects.toMatchObject({ status: 409 });

    const updated = await service.updateHoliday(
      '2026-01-01',
      { name: 'Año Nuevo (ajustado)' },
      actor,
      {},
    );
    expect(updated.name).toBe('Año Nuevo (ajustado)');
    expect(audit.events.at(-1)?.action).toBe('HOLIDAY_UPDATED');

    const imported = await service.importHolidays(
      {
        year: 2026,
        holidays: [
          { date: '2026-01-01', name: 'Año Nuevo' },
          { date: '2026-05-01', name: 'Día del Trabajo' },
        ],
      },
      actor,
      {},
    );
    expect(imported).toEqual({ year: 2026, created: 1, updated: 1, total: 2 });
    expect(terms.holidays.get('2026-01-01')?.name).toBe('Año Nuevo');
    expect(audit.events.at(-1)?.action).toBe('HOLIDAYS_IMPORTED');

    await service.deleteHoliday('2026-05-01', actor, {});
    expect(terms.holidays.has('2026-05-01')).toBe(false);
    expect(audit.events.at(-1)?.action).toBe('HOLIDAY_DELETED');

    await expect(
      service.updateHoliday('2026-12-25', { name: 'Navidad' }, actor, {}),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      service.importHolidays(
        { year: 2026, holidays: [{ date: '2025-12-25', name: 'Navidad' }] },
        actor,
        {},
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
