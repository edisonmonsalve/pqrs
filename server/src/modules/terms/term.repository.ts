import { and, asc, desc, eq, gte, isNull, lte, ne, or, type SQL } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import { clients, holidays, pqrTypes, slaRules } from '../../infra/db/schema.js';
import type {
  ClientDto,
  CreateClientData,
  CreateHolidayData,
  CreatePqrTypeData,
  CreateSlaRuleData,
  HolidayRecord,
  PqrTypeDto,
  SlaOverlapParams,
  SlaRuleRecord,
  TermRepository,
  UpdateClientData,
  UpdatePqrTypeData,
  UpdateSlaRuleData,
} from './term.types.js';

type ClientRow = typeof clients.$inferSelect;
type PqrTypeRow = typeof pqrTypes.$inferSelect;
type HolidayRow = typeof holidays.$inferSelect;

function mapClient(row: ClientRow): ClientDto {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    radicadoFormat: row.radicadoFormat,
    active: row.active,
  };
}

function mapPqrType(row: PqrTypeRow): PqrTypeDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    active: row.active,
  };
}

function mapHoliday(row: HolidayRow): HolidayRecord {
  return {
    date: row.date,
    name: row.name,
    year: row.year,
    createdAt: row.createdAt,
  };
}

const slaRuleSelection = {
  id: slaRules.id,
  clientId: slaRules.clientId,
  clientName: clients.name,
  clientCode: clients.code,
  pqrTypeId: slaRules.pqrTypeId,
  pqrTypeName: pqrTypes.name,
  pqrTypeCode: pqrTypes.code,
  businessDays: slaRules.businessDays,
  internalGoalDays: slaRules.internalGoalDays,
  validFrom: slaRules.validFrom,
  validTo: slaRules.validTo,
  active: slaRules.active,
  createdAt: slaRules.createdAt,
  updatedAt: slaRules.updatedAt,
};

export class DrizzleTermRepository implements TermRepository {
  constructor(private readonly db: Database) {}

  async findClientById(id: string): Promise<ClientDto | null> {
    const rows = await this.db.select().from(clients).where(eq(clients.id, id)).limit(1);
    return rows[0] ? mapClient(rows[0]) : null;
  }

  async findClientByCode(code: string): Promise<ClientDto | null> {
    const rows = await this.db.select().from(clients).where(eq(clients.code, code)).limit(1);
    return rows[0] ? mapClient(rows[0]) : null;
  }

  async listClients(): Promise<ClientDto[]> {
    const rows = await this.db.select().from(clients).orderBy(asc(clients.name), asc(clients.code));
    return rows.map(mapClient);
  }

  async createClient(data: CreateClientData): Promise<ClientDto> {
    await this.db.insert(clients).values({
      id: data.id,
      name: data.name,
      code: data.code,
      radicadoFormat: data.radicadoFormat,
      active: true,
    });
    const created = await this.findClientById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el cliente recién creado');
    }
    return created;
  }

  async updateClient(id: string, data: UpdateClientData): Promise<ClientDto | null> {
    const patch: Partial<typeof clients.$inferInsert> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.code !== undefined) patch.code = data.code;
    if (data.radicadoFormat !== undefined) patch.radicadoFormat = data.radicadoFormat;
    if (data.active !== undefined) patch.active = data.active;

    if (Object.keys(patch).length > 0) {
      await this.db.update(clients).set(patch).where(eq(clients.id, id));
    }

    return this.findClientById(id);
  }

  async findPqrTypeById(id: string): Promise<PqrTypeDto | null> {
    const rows = await this.db.select().from(pqrTypes).where(eq(pqrTypes.id, id)).limit(1);
    return rows[0] ? mapPqrType(rows[0]) : null;
  }

  async findPqrTypeByCode(code: string): Promise<PqrTypeDto | null> {
    const rows = await this.db.select().from(pqrTypes).where(eq(pqrTypes.code, code)).limit(1);
    return rows[0] ? mapPqrType(rows[0]) : null;
  }

  async listPqrTypes(): Promise<PqrTypeDto[]> {
    const rows = await this.db
      .select()
      .from(pqrTypes)
      .orderBy(asc(pqrTypes.name), asc(pqrTypes.code));
    return rows.map(mapPqrType);
  }

  async createPqrType(data: CreatePqrTypeData): Promise<PqrTypeDto> {
    await this.db.insert(pqrTypes).values({
      id: data.id,
      code: data.code,
      name: data.name,
      description: data.description,
      active: true,
    });
    const created = await this.findPqrTypeById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el tipo de PQR recién creado');
    }
    return created;
  }

  async updatePqrType(id: string, data: UpdatePqrTypeData): Promise<PqrTypeDto | null> {
    const patch: Partial<typeof pqrTypes.$inferInsert> = {};
    if (data.code !== undefined) patch.code = data.code;
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.active !== undefined) patch.active = data.active;

    if (Object.keys(patch).length > 0) {
      await this.db.update(pqrTypes).set(patch).where(eq(pqrTypes.id, id));
    }

    return this.findPqrTypeById(id);
  }

  async listSlaRules(): Promise<SlaRuleRecord[]> {
    return this.db
      .select(slaRuleSelection)
      .from(slaRules)
      .innerJoin(clients, eq(slaRules.clientId, clients.id))
      .innerJoin(pqrTypes, eq(slaRules.pqrTypeId, pqrTypes.id))
      .orderBy(asc(clients.name), asc(pqrTypes.name), desc(slaRules.validFrom));
  }

  async findSlaRuleById(id: string): Promise<SlaRuleRecord | null> {
    const rows = await this.db
      .select(slaRuleSelection)
      .from(slaRules)
      .innerJoin(clients, eq(slaRules.clientId, clients.id))
      .innerJoin(pqrTypes, eq(slaRules.pqrTypeId, pqrTypes.id))
      .where(eq(slaRules.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findOverlappingSlaRule(params: SlaOverlapParams): Promise<{ id: string } | null> {
    const conditions: SQL[] = [
      eq(slaRules.clientId, params.clientId),
      eq(slaRules.pqrTypeId, params.pqrTypeId),
      eq(slaRules.active, true),
    ];

    const endCondition = or(isNull(slaRules.validTo), gte(slaRules.validTo, params.validFrom));
    if (endCondition) conditions.push(endCondition);
    if (params.validTo) conditions.push(lte(slaRules.validFrom, params.validTo));
    if (params.excludeId) conditions.push(ne(slaRules.id, params.excludeId));

    const rows = await this.db
      .select({ id: slaRules.id })
      .from(slaRules)
      .where(and(...conditions))
      .limit(1);
    return rows[0] ?? null;
  }

  async createSlaRule(data: CreateSlaRuleData): Promise<SlaRuleRecord> {
    await this.db.insert(slaRules).values({
      id: data.id,
      clientId: data.clientId,
      pqrTypeId: data.pqrTypeId,
      businessDays: data.businessDays,
      internalGoalDays: data.internalGoalDays,
      validFrom: data.validFrom,
      validTo: data.validTo,
      active: data.active,
    });
    const created = await this.findSlaRuleById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar la regla SLA recién creada');
    }
    return created;
  }

  async updateSlaRule(id: string, data: UpdateSlaRuleData): Promise<SlaRuleRecord | null> {
    const patch: Partial<typeof slaRules.$inferInsert> = {};
    if (data.businessDays !== undefined) patch.businessDays = data.businessDays;
    if (data.internalGoalDays !== undefined) patch.internalGoalDays = data.internalGoalDays;
    if (data.validFrom !== undefined) patch.validFrom = data.validFrom;
    if (data.validTo !== undefined) patch.validTo = data.validTo;
    if (data.active !== undefined) patch.active = data.active;

    if (Object.keys(patch).length > 0) {
      await this.db.update(slaRules).set(patch).where(eq(slaRules.id, id));
    }

    return this.findSlaRuleById(id);
  }

  async listHolidays(year?: number): Promise<HolidayRecord[]> {
    const where = year === undefined ? undefined : eq(holidays.year, year);
    const rows = await this.db.select().from(holidays).where(where).orderBy(asc(holidays.date));
    return rows.map(mapHoliday);
  }

  async findHolidayByDate(date: string): Promise<HolidayRecord | null> {
    const rows = await this.db.select().from(holidays).where(eq(holidays.date, date)).limit(1);
    return rows[0] ? mapHoliday(rows[0]) : null;
  }

  async createHoliday(data: CreateHolidayData): Promise<HolidayRecord> {
    await this.db.insert(holidays).values({
      date: data.date,
      name: data.name,
      year: data.year,
    });
    const created = await this.findHolidayByDate(data.date);
    if (!created) {
      throw new Error('No se pudo recuperar el festivo recién creado');
    }
    return created;
  }

  async updateHolidayName(date: string, name: string): Promise<HolidayRecord | null> {
    await this.db.update(holidays).set({ name }).where(eq(holidays.date, date));
    return this.findHolidayByDate(date);
  }

  async deleteHoliday(date: string): Promise<void> {
    await this.db.delete(holidays).where(eq(holidays.date, date));
  }
}
