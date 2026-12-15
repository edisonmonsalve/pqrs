import type { AuditEventDto, PaginatedResponse } from '@pqr/shared';
import { apiRequest } from './http';

export interface ListAuditEventsParams {
  page: number;
  pageSize: number;
  action?: string;
  excludeAction?: string;
  excludeActions?: string;
  entityType?: string;
  order?: 'asc' | 'desc';
}

export const auditApi = {
  list(params: ListAuditEventsParams) {
    const searchParams = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (params.action) searchParams.set('action', params.action);
    if (params.excludeAction) searchParams.set('excludeAction', params.excludeAction);
    if (params.excludeActions) searchParams.set('excludeActions', params.excludeActions);
    if (params.entityType) searchParams.set('entityType', params.entityType);
    if (params.order) searchParams.set('order', params.order);

    return apiRequest<PaginatedResponse<AuditEventDto>>(`/audit-events?${searchParams.toString()}`);
  },
};
