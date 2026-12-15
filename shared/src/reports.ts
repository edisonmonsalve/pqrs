import { z } from 'zod';
import { calendarDateSchema } from './catalogs.js';
import type { CaseStatus } from './cases.js';

// Contratos de tablero e informes (RF-27 a RF-29). Las fórmulas de
// cumplimiento son provisionales hasta que Discol cierre la definición
// oficial de informe: ver ADR-015. El período filtra recepciones, respuestas
// enviadas y alertas; la foto operativa (vencidos, riesgo, carga) es actual.

export const reportPeriodQuerySchema = z
  .object({
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.from && value.to && value.from > value.to) {
      context.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'La fecha inicial no puede ser posterior a la final',
      });
    }
    if (value.from && value.to) {
      const days = (Date.parse(value.to) - Date.parse(value.from)) / (24 * 60 * 60 * 1000) + 1;
      if (days > 366) {
        context.addIssue({
          code: 'custom',
          path: ['to'],
          message: 'El período máximo es de 366 días',
        });
      }
    }
  });

export type ReportPeriodQuery = z.infer<typeof reportPeriodQuerySchema>;

export interface ReportPeriodDto {
  /** Fechas inclusivas AAAA-MM-DD en hora de Bogotá ya resueltas por el servidor. */
  from: string;
  to: string;
}

export interface ReportTotalsDto {
  /** Casos recibidos en el período. */
  received: number;
  /** Casos recibidos en el período con plazo calculado (clasificados alguna vez). */
  classified: number;
  /** Casos recibidos en el período aún por clasificar. */
  pendingClassification: number;
  /** Respuestas enviadas en el período (con sentAt). */
  sentResponses: number;
  /** Envíos del período dentro de la fecha límite legal del caso. */
  onTimeResponses: number;
  /** Porcentaje (0–100, 1 decimal) de envíos medibles dentro del plazo; null si no hubo envíos medibles. */
  complianceRate: number | null;
  /** Días promedio recepción → primer envío, envíos del período; null sin envíos. */
  avgResponseDays: number | null;
  // Foto operativa actual (sin filtro de período):
  openNow: number;
  overdueNow: number;
  goalBreachedNow: number;
  atRiskNow: number;
  pendingNow: number;
}

export interface ReportStatusSliceDto {
  status: CaseStatus;
  received: number;
  openNow: number;
}

export interface ReportGroupSliceDto {
  /** null = sin clasificar (bucket «Sin clasificar»). */
  id: string | null;
  name: string;
  received: number;
  openNow: number;
  overdueNow: number;
  sentResponses: number;
  onTimeResponses: number;
  complianceRate: number | null;
  avgResponseDays: number | null;
}

export interface ReportAssigneeSliceDto {
  userId: string | null;
  name: string;
  openAssigned: number;
  overdueAssigned: number;
}

export interface ReportAlertSliceDto {
  threshold: string;
  count: number;
}

export interface ReportSeriesPointDto {
  /** Día AAAA-MM-DD (Bogotá). */
  date: string;
  received: number;
  sent: number;
}

export interface ReportSummaryDto {
  generatedAt: string;
  period: ReportPeriodDto;
  totals: ReportTotalsDto;
  byStatus: ReportStatusSliceDto[];
  byClient: ReportGroupSliceDto[];
  byType: ReportGroupSliceDto[];
  byAssignee: ReportAssigneeSliceDto[];
  alertsByThreshold: ReportAlertSliceDto[];
  series: ReportSeriesPointDto[];
}
