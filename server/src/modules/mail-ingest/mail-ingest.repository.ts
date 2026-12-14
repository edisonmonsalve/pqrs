import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import { attachments, caseEvents, cases, emailMessages, mailboxes } from '../../infra/db/schema.js';
import type {
  AttachmentStorage,
  MailboxRecord,
  MailIngestRepository,
  NewIngestedCaseData,
} from './mail-ingest.types.js';

export class FsAttachmentStorage implements AttachmentStorage {
  constructor(private readonly baseDir: string) {}

  async save(storageKey: string, content: Buffer): Promise<void> {
    const target = resolve(this.baseDir, storageKey);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

export class DrizzleMailIngestRepository implements MailIngestRepository {
  constructor(private readonly db: Database) {}

  async ensureMailbox(email: string): Promise<MailboxRecord> {
    const rows = await this.db.select().from(mailboxes).where(eq(mailboxes.email, email)).limit(1);
    const existing = rows[0];
    if (existing) {
      return {
        id: existing.id,
        email: existing.email,
        uidValidity: existing.uidValidity,
        lastUid: existing.lastUid,
      };
    }

    const id = randomUUID();
    await this.db.insert(mailboxes).values({
      id,
      name: email.split('@')[0] ?? email,
      email,
      purpose: 'PQR',
      active: true,
    });
    return { id, email, uidValidity: 0, lastUid: 0 };
  }

  async messageExists(mailboxId: string, messageIdHash: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: emailMessages.id })
      .from(emailMessages)
      .where(
        and(eq(emailMessages.mailboxId, mailboxId), eq(emailMessages.messageIdHash, messageIdHash)),
      )
      .limit(1);
    return rows.length > 0;
  }

  async createIngestedCase(data: NewIngestedCaseData): Promise<string> {
    await this.db.transaction(async (tx) => {
      await tx.insert(cases).values({
        id: data.caseId,
        radicado: null,
        clientId: null,
        pqrTypeId: null,
        status: 'RADICADA',
        classificationStatus: 'PENDING',
        origin: 'EMAIL',
        subject: data.subject,
        senderEmail: data.senderEmail,
        senderName: data.senderName,
        receivedAt: data.receivedAt,
        dateHeader: data.dateHeader,
        deadlineAt: null,
        internalGoalAt: null,
        lastMessageId: data.messageId,
        threadRootMessageId: data.messageId,
        threadRootHash: data.messageIdHash,
      });

      const emailRowId = randomUUID();
      await tx.insert(emailMessages).values({
        id: emailRowId,
        caseId: data.caseId,
        mailboxId: data.mailboxId,
        direction: 'INBOUND',
        messageId: data.messageId ?? `unknown-${data.messageIdHash}`,
        messageIdHash: data.messageIdHash,
        fingerprint: data.fingerprint,
        inReplyTo: data.inReplyTo,
        referencesHeader: data.references,
        fromEmail: data.senderEmail,
        fromName: data.senderName,
        toJson: data.to,
        ccJson: data.cc,
        subject: data.subject,
        sentAt: data.dateHeader,
        receivedAt: data.receivedAt,
        bodyText: data.text,
        bodyHtml: data.html,
        rawPath: data.rawPath,
      });

      for (const attachment of data.attachments) {
        await tx.insert(attachments).values({
          id: attachment.id,
          emailMessageId: emailRowId,
          filename: attachment.filename,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          storageKey: attachment.storageKey,
          sha256: attachment.sha256,
        });
      }

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'CREATED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.receivedAt,
        afterJson: {
          origin: 'EMAIL',
          classificationStatus: 'PENDING',
          mailboxId: data.mailboxId,
          messageIdHash: data.messageIdHash,
        },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });

    return data.caseId;
  }

  async updateCursor(
    mailboxId: string,
    uidValidity: number,
    lastUid: number,
    syncedAt: Date,
  ): Promise<void> {
    await this.db
      .update(mailboxes)
      .set({ uidValidity, lastUid, lastSyncedAt: syncedAt })
      .where(eq(mailboxes.id, mailboxId));
  }
}
