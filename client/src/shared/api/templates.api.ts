import type {
  CreateResponseTemplateInput,
  DataResponse,
  ResponseTemplateDto,
  UpdateResponseTemplateInput,
} from '@pqr/shared';
import { apiRequest } from './http';

export const templatesApi = {
  list() {
    return apiRequest<DataResponse<ResponseTemplateDto[]>>('/templates');
  },

  create(input: CreateResponseTemplateInput) {
    return apiRequest<DataResponse<ResponseTemplateDto>>('/templates', {
      method: 'POST',
      body: input,
    });
  },

  update(id: string, input: UpdateResponseTemplateInput) {
    return apiRequest<DataResponse<ResponseTemplateDto>>(`/templates/${id}`, {
      method: 'PATCH',
      body: input,
    });
  },
};
