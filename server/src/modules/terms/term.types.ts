import type { ClientDto, PqrTypeDto } from '@pqr/shared';

export type { ClientDto, PqrTypeDto };

export interface SlaRuleRecord {
  id: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  pqrTypeId: string;
  pqrTypeName: string;
  pqrTypeCode: string;
  businessDays: number;
  internalGoalDays: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface HolidayRecord {
  date: string;
  name: string;
  year: number;
  createdAt: Date;
}

export interface CreateClientData {
  id: string;
  name: string;
  code: string;
  radicadoFormat: string;
}

export interface UpdateClientData {
  name?: string;
  code?: string;
  radicadoFormat?: string;
  active?: boolean;
}

export interface CreatePqrTypeData {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface UpdatePqrTypeData {
  code?: string;
  name?: string;
  description?: string | null;
  active?: boolean;
}

export interface CreateSlaRuleData {
  id: string;
  clientId: string;
  pqrTypeId: string;
  businessDays: number;
  internalGoalDays: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}

export interface UpdateSlaRuleData {
  businessDays?: number;
  internalGoalDays?: number;
  validFrom?: string;
  validTo?: string | null;
  active?: boolean;
}

export interface SlaOverlapParams {
  clientId: string;
  pqrTypeId: string;
  validFrom: string;
  validTo: string | null;
  excludeId?: string;
}

export interface CreateHolidayData {
  date: string;
  name: string;
  year: number;
}

export interface TermRepository {
  findClientById(id: string): Promise<ClientDto | null>;
  findClientByCode(code: string): Promise<ClientDto | null>;
  listClients(): Promise<ClientDto[]>;
  createClient(data: CreateClientData): Promise<ClientDto>;
  updateClient(id: string, data: UpdateClientData): Promise<ClientDto | null>;

  findPqrTypeById(id: string): Promise<PqrTypeDto | null>;
  findPqrTypeByCode(code: string): Promise<PqrTypeDto | null>;
  listPqrTypes(): Promise<PqrTypeDto[]>;
  createPqrType(data: CreatePqrTypeData): Promise<PqrTypeDto>;
  updatePqrType(id: string, data: UpdatePqrTypeData): Promise<PqrTypeDto | null>;

  listSlaRules(): Promise<SlaRuleRecord[]>;
  findSlaRuleById(id: string): Promise<SlaRuleRecord | null>;
  findOverlappingSlaRule(params: SlaOverlapParams): Promise<{ id: string } | null>;
  createSlaRule(data: CreateSlaRuleData): Promise<SlaRuleRecord>;
  updateSlaRule(id: string, data: UpdateSlaRuleData): Promise<SlaRuleRecord | null>;

  listHolidays(year?: number): Promise<HolidayRecord[]>;
  findHolidayByDate(date: string): Promise<HolidayRecord | null>;
  createHoliday(data: CreateHolidayData): Promise<HolidayRecord>;
  updateHolidayName(date: string, name: string): Promise<HolidayRecord | null>;
  deleteHoliday(date: string): Promise<void>;
}
