import type {
  ClientDto,
  CreateClientInput,
  CreateHolidayInput,
  CreatePqrTypeInput,
  CreateSlaRuleInput,
  DataResponse,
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
import { apiRequest } from './http';

export const termsApi = {
  listClients() {
    return apiRequest<DataResponse<ClientDto[]>>('/terms/clients');
  },

  createClient(input: CreateClientInput) {
    return apiRequest<DataResponse<ClientDto>>('/terms/clients', {
      method: 'POST',
      body: input,
    });
  },

  updateClient(id: string, input: UpdateClientInput) {
    return apiRequest<DataResponse<ClientDto>>(`/terms/clients/${id}`, {
      method: 'PATCH',
      body: input,
    });
  },

  listPqrTypes() {
    return apiRequest<DataResponse<PqrTypeDto[]>>('/terms/pqr-types');
  },

  createPqrType(input: CreatePqrTypeInput) {
    return apiRequest<DataResponse<PqrTypeDto>>('/terms/pqr-types', {
      method: 'POST',
      body: input,
    });
  },

  updatePqrType(id: string, input: UpdatePqrTypeInput) {
    return apiRequest<DataResponse<PqrTypeDto>>(`/terms/pqr-types/${id}`, {
      method: 'PATCH',
      body: input,
    });
  },

  listSlaRules() {
    return apiRequest<DataResponse<SlaRuleDto[]>>('/terms/sla-rules');
  },

  createSlaRule(input: CreateSlaRuleInput) {
    return apiRequest<DataResponse<SlaRuleDto>>('/terms/sla-rules', {
      method: 'POST',
      body: input,
    });
  },

  updateSlaRule(id: string, input: UpdateSlaRuleInput) {
    return apiRequest<DataResponse<SlaRuleDto>>(`/terms/sla-rules/${id}`, {
      method: 'PATCH',
      body: input,
    });
  },

  listHolidays(year?: number) {
    const query = year === undefined ? '' : `?year=${year}`;
    return apiRequest<DataResponse<HolidayDto[]>>(`/terms/holidays${query}`);
  },

  createHoliday(input: CreateHolidayInput) {
    return apiRequest<DataResponse<HolidayDto>>('/terms/holidays', {
      method: 'POST',
      body: input,
    });
  },

  updateHoliday(date: string, input: UpdateHolidayInput) {
    return apiRequest<DataResponse<HolidayDto>>(`/terms/holidays/${date}`, {
      method: 'PATCH',
      body: input,
    });
  },

  deleteHoliday(date: string) {
    return apiRequest<void>(`/terms/holidays/${date}`, {
      method: 'DELETE',
    });
  },

  importHolidays(input: ImportHolidaysInput) {
    return apiRequest<DataResponse<ImportHolidaysResultDto>>('/terms/holidays/import', {
      method: 'POST',
      body: input,
    });
  },
};
