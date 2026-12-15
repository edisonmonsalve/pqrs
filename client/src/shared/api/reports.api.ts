import type { DataResponse, ReportSummaryDto } from '@pqr/shared';
import { apiDownload, apiRequest } from './http';

export interface ReportPeriodParams {
  from?: string;
  to?: string;
}

export const reportsApi = {
  summary(params: ReportPeriodParams = {}) {
    const searchParams = new URLSearchParams();
    if (params.from) searchParams.set('from', params.from);
    if (params.to) searchParams.set('to', params.to);
    const query = searchParams.toString();
    return apiRequest<DataResponse<ReportSummaryDto>>(
      `/reports/summary${query ? `?${query}` : ''}`,
    );
  },

  /** Descarga el informe mensual corporativo en XLSX (SSR, formato Discol). */
  downloadMonthly(from: string, to: string) {
    return apiDownload(
      `/reports/monthly.xlsx?from=${from}&to=${to}`,
      `informe-discol_${from}_${to}.xlsx`,
    );
  },
};

/** Fecha de hoy en America/Bogota como AAAA-MM-DD. */
export function bogotaToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Resta días calendario a una fecha AAAA-MM-DD y devuelve AAAA-MM-DD. */
export function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day! + days));
  return date.toISOString().slice(0, 10);
}
