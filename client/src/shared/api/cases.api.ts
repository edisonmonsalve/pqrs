import type {
  AddCaseNoteInput,
  AssignableUserDto,
  AssignCaseInput,
  CaseDetailDto,
  CaseDto,
  CaseEmailHtmlDto,
  CaseNoteDto,
  CaseResponseDto,
  CaseRisk,
  CaseStatus,
  ClassificationParams,
  ClassificationPreviewInput,
  ClassificationPreviewResult,
  ClassifyCaseInput,
  ClientDto,
  CreateCaseInput,
  CreateCaseResponseInput,
  DataResponse,
  PaginatedResponse,
  PqrTypeDto,
  ResponseTemplateDto,
  ResponseUploadDto,
  TransitionCaseInput,
} from '@pqr/shared';
import { apiBlob, apiDownload, apiRequest, apiUpload } from './http';

export interface ListCasesParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: CaseStatus;
  clientId?: string;
  pqrTypeId?: string;
  assigneeId?: string;
  classificationStatus?: 'PENDING' | 'CLASSIFIED';
  risk?: CaseRisk;
  origin?: 'EMAIL' | 'MANUAL' | 'MIGRATED';
  sort?: 'deadline' | 'recent' | 'oldest' | 'activity';
  from?: string;
  to?: string;
  unassigned?: boolean;
  unread?: boolean;
  newEmails?: boolean;
}

export const casesApi = {
  list(params: ListCasesParams) {
    const searchParams = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });

    if (params.search) searchParams.set('search', params.search);
    if (params.status) searchParams.set('status', params.status);
    if (params.clientId) searchParams.set('clientId', params.clientId);
    if (params.pqrTypeId) searchParams.set('pqrTypeId', params.pqrTypeId);
    if (params.assigneeId) searchParams.set('assigneeId', params.assigneeId);
    if (params.classificationStatus) {
      searchParams.set('classificationStatus', params.classificationStatus);
    }
    if (params.risk) searchParams.set('risk', params.risk);
    if (params.origin) searchParams.set('origin', params.origin);
    if (params.sort) searchParams.set('sort', params.sort);
    if (params.from) searchParams.set('from', params.from);
    if (params.to) searchParams.set('to', params.to);
    if (params.unassigned) searchParams.set('unassigned', 'true');
    if (params.unread) searchParams.set('unread', 'true');
    if (params.newEmails) searchParams.set('newEmails', 'true');

    return apiRequest<PaginatedResponse<CaseDto>>(`/cases?${searchParams.toString()}`);
  },

  create(input: CreateCaseInput) {
    return apiRequest<DataResponse<CaseDto>>('/cases', {
      method: 'POST',
      body: input,
    });
  },

  detail(id: string) {
    return apiRequest<DataResponse<CaseDetailDto>>(`/cases/${id}`);
  },

  assign(id: string, input: AssignCaseInput) {
    return apiRequest<DataResponse<CaseDto>>(`/cases/${id}/assign`, {
      method: 'POST',
      body: input,
    });
  },

  transition(id: string, input: TransitionCaseInput) {
    return apiRequest<DataResponse<CaseDto>>(`/cases/${id}/transition`, {
      method: 'POST',
      body: input,
    });
  },

  addNote(id: string, input: AddCaseNoteInput) {
    return apiRequest<DataResponse<CaseNoteDto>>(`/cases/${id}/notes`, {
      method: 'POST',
      body: input,
    });
  },

  responseTemplates(id: string) {
    return apiRequest<DataResponse<ResponseTemplateDto[]>>(`/cases/${id}/response-templates`);
  },

  uploadResponseAttachment(id: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return apiUpload<DataResponse<ResponseUploadDto>>(
      `/cases/${id}/response-attachments`,
      formData,
      'No se pudo subir el archivo',
    );
  },

  createResponse(id: string, input: CreateCaseResponseInput) {
    return apiRequest<DataResponse<CaseResponseDto>>(`/cases/${id}/responses`, {
      method: 'POST',
      body: input,
    });
  },

  sendResponse(id: string, responseId: string) {
    return apiRequest<DataResponse<CaseResponseDto>>(`/cases/${id}/responses/${responseId}/send`, {
      method: 'POST',
    });
  },

  classify(id: string, input: ClassifyCaseInput) {
    return apiRequest<DataResponse<CaseDto>>(`/cases/${id}/classify`, {
      method: 'POST',
      body: input,
    });
  },

  downloadAttachment(caseId: string, emailId: string, attachmentId: string, filename: string) {
    return apiDownload(
      `/cases/${caseId}/emails/${emailId}/attachments/${attachmentId}/download`,
      filename,
    );
  },

  attachmentBlob(caseId: string, emailId: string, attachmentId: string) {
    return apiBlob(
      `/cases/${caseId}/emails/${emailId}/attachments/${attachmentId}/download`,
      'No se pudo cargar la imagen del correo',
    );
  },

  downloadRawEmail(caseId: string, emailId: string, filename = 'correo-original.eml') {
    return apiDownload(`/cases/${caseId}/emails/${emailId}/raw`, filename);
  },

  emailHtml(caseId: string, emailId: string) {
    return apiRequest<DataResponse<CaseEmailHtmlDto>>(`/cases/${caseId}/emails/${emailId}/html`);
  },

  classificationParams() {
    return apiRequest<DataResponse<ClassificationParams>>('/cases/classification-params');
  },

  updateClassificationParams(input: ClassificationParams) {
    return apiRequest<DataResponse<ClassificationParams>>('/cases/classification-params', {
      method: 'PUT',
      body: input,
    });
  },

  previewClassification(input: ClassificationPreviewInput) {
    return apiRequest<DataResponse<ClassificationPreviewResult>>(
      '/cases/classification-params/preview',
      {
        method: 'POST',
        body: input,
      },
    );
  },

  assignableUsers() {
    return apiRequest<DataResponse<AssignableUserDto[]>>('/cases/assignable-users');
  },

  clients() {
    return apiRequest<DataResponse<ClientDto[]>>('/cases/clients');
  },

  pqrTypes() {
    return apiRequest<DataResponse<PqrTypeDto[]>>('/cases/pqr-types');
  },
};
