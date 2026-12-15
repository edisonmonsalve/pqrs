import { z } from 'zod';
import { calendarDateSchema } from './catalogs.js';
import type { Role } from './roles.js';

// Contrato del visor global de auditoría (RF-24 a RF-26): lectura paginada de
// audit_events con filtros. Solo lectura; los eventos son inmutables (RNF-07).

export const listAuditEventsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  action: z.string().trim().max(80).optional(),
  excludeAction: z.string().trim().max(80).optional(),
  excludeActions: z.string().trim().max(200).optional(),
  entityType: z.string().trim().max(80).optional(),
  actorUserId: z.string().uuid().optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
});

export type ListAuditEventsQuery = z.infer<typeof listAuditEventsQuerySchema>;

export interface AuditEventDto {
  id: number;
  actorUserId: string | null;
  actorName: string | null;
  actorRole: Role | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  occurredAt: string;
}
