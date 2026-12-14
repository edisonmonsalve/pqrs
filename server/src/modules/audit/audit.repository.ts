import type { Database } from '../../infra/db/client.js';
import { auditEvents } from '../../infra/db/schema.js';
import type { AuditEventInput, AuditWriter } from './audit.types.js';

export class DrizzleAuditWriter implements AuditWriter {
  constructor(private readonly db: Database) {}

  async record(event: AuditEventInput): Promise<void> {
    await this.db.insert(auditEvents).values({
      actorUserId: event.actorUserId ?? null,
      actorRole: event.actorRole ?? null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId ?? null,
      beforeJson: event.before ?? null,
      afterJson: event.after ?? null,
      ip: event.ip ?? null,
      userAgent: event.userAgent ?? null,
      requestId: event.requestId ?? null,
    });
  }
}
