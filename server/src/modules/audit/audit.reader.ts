import { and, asc, count, desc, eq, gte, like, lte, ne, notInArray, type SQL } from 'drizzle-orm';
import type { AuditEventDto, ListAuditEventsQuery } from '@pqr/shared';
import type { Database } from '../../infra/db/client.js';
import { auditEvents, users } from '../../infra/db/schema.js';

export interface AuditListResult {
  items: AuditEventDto[];
  total: number;
}

export interface AuditReader {
  list(query: ListAuditEventsQuery): Promise<AuditListResult>;
}

export class DrizzleAuditReader implements AuditReader {
  constructor(private readonly db: Database) {}

  async list(query: ListAuditEventsQuery): Promise<AuditListResult> {
    const filters: SQL[] = [];

    if (query.action) {
      filters.push(like(auditEvents.action, `%${query.action}%`));
    }
    if (query.excludeAction) {
      filters.push(ne(auditEvents.action, query.excludeAction));
    }
    if (query.excludeActions) {
      const excluded = query.excludeActions
        .split(',')
        .map((action) => action.trim().toUpperCase())
        .filter(Boolean);
      if (excluded.length > 0) {
        filters.push(notInArray(auditEvents.action, excluded));
      }
    }
    if (query.entityType) {
      filters.push(eq(auditEvents.entityType, query.entityType));
    }
    if (query.actorUserId) {
      filters.push(eq(auditEvents.actorUserId, query.actorUserId));
    }
    if (query.from) {
      filters.push(gte(auditEvents.occurredAt, new Date(`${query.from}T00:00:00.000Z`)));
    }
    if (query.to) {
      filters.push(lte(auditEvents.occurredAt, new Date(`${query.to}T23:59:59.999Z`)));
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, totalRows] = await Promise.all([
      this.db
        .select({
          id: auditEvents.id,
          actorUserId: auditEvents.actorUserId,
          actorName: users.fullName,
          actorRole: auditEvents.actorRole,
          action: auditEvents.action,
          entityType: auditEvents.entityType,
          entityId: auditEvents.entityId,
          before: auditEvents.beforeJson,
          after: auditEvents.afterJson,
          ip: auditEvents.ip,
          userAgent: auditEvents.userAgent,
          requestId: auditEvents.requestId,
          occurredAt: auditEvents.occurredAt,
        })
        .from(auditEvents)
        .leftJoin(users, eq(auditEvents.actorUserId, users.id))
        .where(where)
        .orderBy(
          query.order === 'asc' ? asc(auditEvents.occurredAt) : desc(auditEvents.occurredAt),
          query.order === 'asc' ? asc(auditEvents.id) : desc(auditEvents.id),
        )
        .limit(query.pageSize)
        .offset(offset),
      this.db.select({ value: count() }).from(auditEvents).where(where),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        actorUserId: row.actorUserId,
        actorName: row.actorName,
        actorRole: row.actorRole,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        before: row.before ?? null,
        after: row.after ?? null,
        ip: row.ip,
        userAgent: row.userAgent,
        requestId: row.requestId,
        occurredAt: row.occurredAt.toISOString(),
      })),
      total: totalRows[0]?.value ?? 0,
    };
  }
}
