import { randomUUID } from 'node:crypto';
import type {
  AuthUser,
  ClientDto,
  CreateClientInput,
  CreateHolidayInput,
  CreatePqrTypeInput,
  CreateSlaRuleInput,
  HolidayDto,
  ImportHolidaysInput,
  ImportHolidaysResultDto,
  PqrTypeDto,
  SlaRuleDto,
  UpdateClientInput,
  UpdateHolidayInput,
  UpdatePqrTypeInput,
  UpdateSlaRuleInput,
} from '@pqr/shared';
import { isDuplicateEntryError } from '../../infra/db/errors.js';
import { conflict, notFound, validationError } from '../../infra/http/errors.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import type {
  HolidayRecord,
  SlaRuleRecord,
  TermRepository,
  UpdateClientData,
  UpdatePqrTypeData,
  UpdateSlaRuleData,
} from './term.types.js';

export interface TermServiceDeps {
  terms: TermRepository;
  audit: AuditWriter;
}

function toSlaRuleDto(record: SlaRuleRecord): SlaRuleDto {
  return {
    id: record.id,
    clientId: record.clientId,
    clientName: record.clientName,
    clientCode: record.clientCode,
    pqrTypeId: record.pqrTypeId,
    pqrTypeName: record.pqrTypeName,
    pqrTypeCode: record.pqrTypeCode,
    businessDays: record.businessDays,
    internalGoalDays: record.internalGoalDays,
    validFrom: record.validFrom,
    validTo: record.validTo,
    active: record.active,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toHolidayDto(record: HolidayRecord): HolidayDto {
  return {
    date: record.date,
    name: record.name,
    year: record.year,
    createdAt: record.createdAt.toISOString(),
  };
}

function normalizeDescription(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function assertSlaValues(values: {
  businessDays: number;
  internalGoalDays: number;
  validFrom: string;
  validTo: string | null;
}): void {
  if (values.internalGoalDays >= values.businessDays) {
    throw validationError('La meta interna debe ser menor que el plazo legal en días hábiles');
  }
  if (values.validTo && values.validTo < values.validFrom) {
    throw validationError('La vigencia no puede terminar antes de iniciar');
  }
}

function yearFromDate(date: string): number {
  return Number(date.slice(0, 4));
}

export class TermService {
  private readonly terms: TermRepository;
  private readonly audit: AuditWriter;

  constructor(deps: TermServiceDeps) {
    this.terms = deps.terms;
    this.audit = deps.audit;
  }

  // -------------------------------------------------------------------------
  // Clientes
  // -------------------------------------------------------------------------

  async listClients(): Promise<ClientDto[]> {
    return this.terms.listClients();
  }

  async createClient(
    input: CreateClientInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ClientDto> {
    const existing = await this.terms.findClientByCode(input.code);
    if (existing) {
      throw conflict('Ya existe un cliente con ese código');
    }

    let created: ClientDto;
    try {
      created = await this.terms.createClient({
        id: randomUUID(),
        name: input.name,
        code: input.code,
        radicadoFormat: input.radicadoFormat ?? '{prefix}-{year}-{seq:6}',
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un cliente con ese código');
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CLIENT_CREATED',
      entityType: 'client',
      entityId: created.id,
      after: created,
      ...context,
    });

    return created;
  }

  async updateClient(
    id: string,
    input: UpdateClientInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ClientDto> {
    const current = await this.terms.findClientById(id);
    if (!current) {
      throw notFound('Cliente no encontrado');
    }

    if (input.code !== undefined && input.code !== current.code) {
      const duplicate = await this.terms.findClientByCode(input.code);
      if (duplicate && duplicate.id !== id) {
        throw conflict('Ya existe un cliente con ese código');
      }
    }

    const data: UpdateClientData = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.radicadoFormat !== undefined ? { radicadoFormat: input.radicadoFormat } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };

    let updated: ClientDto | null;
    try {
      updated = await this.terms.updateClient(id, data);
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un cliente con ese código');
      }
      throw error;
    }

    if (!updated) {
      throw notFound('Cliente no encontrado');
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CLIENT_UPDATED',
      entityType: 'client',
      entityId: updated.id,
      before: current,
      after: updated,
      ...context,
    });

    return updated;
  }

  // -------------------------------------------------------------------------
  // Tipos de PQR
  // -------------------------------------------------------------------------

  async listPqrTypes(): Promise<PqrTypeDto[]> {
    return this.terms.listPqrTypes();
  }

  async createPqrType(
    input: CreatePqrTypeInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<PqrTypeDto> {
    const existing = await this.terms.findPqrTypeByCode(input.code);
    if (existing) {
      throw conflict('Ya existe un tipo de PQR con ese código');
    }

    let created: PqrTypeDto;
    try {
      created = await this.terms.createPqrType({
        id: randomUUID(),
        code: input.code,
        name: input.name,
        description: normalizeDescription(input.description) ?? null,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un tipo de PQR con ese código');
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'PQR_TYPE_CREATED',
      entityType: 'pqr_type',
      entityId: created.id,
      after: created,
      ...context,
    });

    return created;
  }

  async updatePqrType(
    id: string,
    input: UpdatePqrTypeInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<PqrTypeDto> {
    const current = await this.terms.findPqrTypeById(id);
    if (!current) {
      throw notFound('Tipo de PQR no encontrado');
    }

    if (input.code !== undefined && input.code !== current.code) {
      const duplicate = await this.terms.findPqrTypeByCode(input.code);
      if (duplicate && duplicate.id !== id) {
        throw conflict('Ya existe un tipo de PQR con ese código');
      }
    }

    const description = normalizeDescription(input.description);
    const data: UpdatePqrTypeData = {
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };

    let updated: PqrTypeDto | null;
    try {
      updated = await this.terms.updatePqrType(id, data);
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un tipo de PQR con ese código');
      }
      throw error;
    }

    if (!updated) {
      throw notFound('Tipo de PQR no encontrado');
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'PQR_TYPE_UPDATED',
      entityType: 'pqr_type',
      entityId: updated.id,
      before: current,
      after: updated,
      ...context,
    });

    return updated;
  }

  // -------------------------------------------------------------------------
  // Reglas SLA / plazos
  // -------------------------------------------------------------------------

  async listSlaRules(): Promise<SlaRuleDto[]> {
    const rules = await this.terms.listSlaRules();
    return rules.map(toSlaRuleDto);
  }

  private async ensureNoSlaOverlap(params: {
    clientId: string;
    pqrTypeId: string;
    validFrom: string;
    validTo: string | null;
    excludeId?: string;
  }): Promise<void> {
    const overlap = await this.terms.findOverlappingSlaRule(params);
    if (overlap) {
      throw conflict(
        'Ya existe una regla SLA activa que se superpone en vigencia para ese cliente y tipo',
      );
    }
  }

  async createSlaRule(
    input: CreateSlaRuleInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<SlaRuleDto> {
    const validTo = input.validTo ?? null;
    assertSlaValues({
      businessDays: input.businessDays,
      internalGoalDays: input.internalGoalDays,
      validFrom: input.validFrom,
      validTo,
    });

    const client = await this.terms.findClientById(input.clientId);
    if (!client) {
      throw notFound('Cliente no encontrado');
    }

    const pqrType = await this.terms.findPqrTypeById(input.pqrTypeId);
    if (!pqrType) {
      throw notFound('Tipo de PQR no encontrado');
    }

    const active = input.active ?? true;
    if (active) {
      await this.ensureNoSlaOverlap({
        clientId: input.clientId,
        pqrTypeId: input.pqrTypeId,
        validFrom: input.validFrom,
        validTo,
      });
    }

    let created: SlaRuleRecord;
    try {
      created = await this.terms.createSlaRule({
        id: randomUUID(),
        clientId: input.clientId,
        pqrTypeId: input.pqrTypeId,
        businessDays: input.businessDays,
        internalGoalDays: input.internalGoalDays,
        validFrom: input.validFrom,
        validTo,
        active,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe una regla SLA con ese cliente, tipo y fecha de inicio');
      }
      throw error;
    }

    const dto = toSlaRuleDto(created);
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SLA_RULE_CREATED',
      entityType: 'sla_rule',
      entityId: dto.id,
      after: dto,
      ...context,
    });

    return dto;
  }

  async updateSlaRule(
    id: string,
    input: UpdateSlaRuleInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<SlaRuleDto> {
    const current = await this.terms.findSlaRuleById(id);
    if (!current) {
      throw notFound('Regla SLA no encontrada');
    }

    const next = {
      businessDays: input.businessDays ?? current.businessDays,
      internalGoalDays: input.internalGoalDays ?? current.internalGoalDays,
      validFrom: input.validFrom ?? current.validFrom,
      validTo: input.validTo !== undefined ? input.validTo : current.validTo,
      active: input.active ?? current.active,
    };

    assertSlaValues(next);

    if (next.active) {
      await this.ensureNoSlaOverlap({
        clientId: current.clientId,
        pqrTypeId: current.pqrTypeId,
        validFrom: next.validFrom,
        validTo: next.validTo,
        excludeId: id,
      });
    }

    const data: UpdateSlaRuleData = {
      ...(input.businessDays !== undefined ? { businessDays: input.businessDays } : {}),
      ...(input.internalGoalDays !== undefined ? { internalGoalDays: input.internalGoalDays } : {}),
      ...(input.validFrom !== undefined ? { validFrom: input.validFrom } : {}),
      ...(input.validTo !== undefined ? { validTo: input.validTo } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };

    let updated: SlaRuleRecord | null;
    try {
      updated = await this.terms.updateSlaRule(id, data);
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe una regla SLA con ese cliente, tipo y fecha de inicio');
      }
      throw error;
    }

    if (!updated) {
      throw notFound('Regla SLA no encontrada');
    }

    const before = toSlaRuleDto(current);
    const after = toSlaRuleDto(updated);
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SLA_RULE_UPDATED',
      entityType: 'sla_rule',
      entityId: after.id,
      before,
      after,
      ...context,
    });

    return after;
  }

  // -------------------------------------------------------------------------
  // Festivos
  // -------------------------------------------------------------------------

  async listHolidays(year?: number): Promise<HolidayDto[]> {
    const rows = await this.terms.listHolidays(year);
    return rows.map(toHolidayDto);
  }

  async createHoliday(
    input: CreateHolidayInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<HolidayDto> {
    const existing = await this.terms.findHolidayByDate(input.date);
    if (existing) {
      throw conflict('Ya existe un festivo registrado para esa fecha');
    }

    let created: HolidayRecord;
    try {
      created = await this.terms.createHoliday({
        date: input.date,
        name: input.name,
        year: yearFromDate(input.date),
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un festivo registrado para esa fecha');
      }
      throw error;
    }

    const dto = toHolidayDto(created);
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'HOLIDAY_CREATED',
      entityType: 'holiday',
      entityId: dto.date,
      after: dto,
      ...context,
    });

    return dto;
  }

  async updateHoliday(
    date: string,
    input: UpdateHolidayInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<HolidayDto> {
    const current = await this.terms.findHolidayByDate(date);
    if (!current) {
      throw notFound('Festivo no encontrado');
    }

    const updated = await this.terms.updateHolidayName(date, input.name);
    if (!updated) {
      throw notFound('Festivo no encontrado');
    }

    const before = toHolidayDto(current);
    const after = toHolidayDto(updated);
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'HOLIDAY_UPDATED',
      entityType: 'holiday',
      entityId: after.date,
      before,
      after,
      ...context,
    });

    return after;
  }

  async deleteHoliday(date: string, actor: AuthUser, context: AuditContext): Promise<void> {
    const current = await this.terms.findHolidayByDate(date);
    if (!current) {
      throw notFound('Festivo no encontrado');
    }

    await this.terms.deleteHoliday(date);

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'HOLIDAY_DELETED',
      entityType: 'holiday',
      entityId: date,
      before: toHolidayDto(current),
      after: null,
      ...context,
    });
  }

  async importHolidays(
    input: ImportHolidaysInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ImportHolidaysResultDto> {
    const seen = new Set<string>();
    for (const holiday of input.holidays) {
      if (!holiday.date.startsWith(`${input.year}-`)) {
        throw validationError(`La fecha ${holiday.date} debe pertenecer al año ${input.year}`);
      }
      if (seen.has(holiday.date)) {
        throw validationError(`La fecha ${holiday.date} está repetida en la importación`);
      }
      seen.add(holiday.date);
    }

    let created = 0;
    let updated = 0;

    for (const holiday of input.holidays) {
      const existing = await this.terms.findHolidayByDate(holiday.date);
      if (existing) {
        await this.terms.updateHolidayName(holiday.date, holiday.name);
        updated += 1;
      } else {
        await this.terms.createHoliday({
          date: holiday.date,
          name: holiday.name,
          year: input.year,
        });
        created += 1;
      }
    }

    const result: ImportHolidaysResultDto = {
      year: input.year,
      created,
      updated,
      total: input.holidays.length,
    };

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'HOLIDAYS_IMPORTED',
      entityType: 'holiday',
      entityId: String(input.year),
      after: result,
      ...context,
    });

    return result;
  }
}
