import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import {
  attachments,
  caseEvents,
  caseResponses,
  cases,
  emailMessages,
  mailboxes,
} from '../../infra/db/schema.js';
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

  async read(storageKey: string): Promise<Buffer> {
    const target = resolve(this.baseDir, storageKey);
    // storageKey proviene de la BD (generado por el servidor); se confina a baseDir.
    if (!target.startsWith(resolve(this.baseDir))) {
      throw new Error('Ruta de archivo inválida');
    }
    return readFile(target);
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

      const emailRowId = data.emailId;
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

  /**
   * Busca el caso de un hilo por cualquiera de los Message-ID conocidos:
   * último mensaje o raíz del caso, correos ya ingeridos y respuestas
   * enviadas por la plataforma (providerMessageId).
   */
  async findCaseIdByAnyMessageId(messageIds: string[]): Promise<string | null> {
    const ids = [...new Set(messageIds.filter(Boolean))];
    if (ids.length === 0) return null;

    const byCase = await this.db
      .select({ id: cases.id })
      .from(cases)
      .where(or(inArray(cases.lastMessageId, ids), inArray(cases.threadRootMessageId, ids)))
      .orderBy(desc(cases.updatedAt))
      .limit(1);
    if (byCase[0]) return byCase[0].id;

    const byEmail = await this.db
      .select({ caseId: emailMessages.caseId })
      .from(emailMessages)
      .where(inArray(emailMessages.messageId, ids))
      .orderBy(desc(emailMessages.createdAt))
      .limit(1);
    if (byEmail[0]) return byEmail[0].caseId;

    const byResponse = await this.db
      .select({ caseId: caseResponses.caseId })
      .from(caseResponses)
      .where(inArray(caseResponses.providerMessageId, ids))
      .limit(1);
    return byResponse[0]?.caseId ?? null;
  }

  /** Adjunta un correo entrante a un caso existente del mismo hilo. */
  async attachEmailToCase(data: NewIngestedCaseData): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(emailMessages).values({
        id: data.emailId,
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
          emailMessageId: data.emailId,
          filename: attachment.filename,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          storageKey: attachment.storageKey,
          sha256: attachment.sha256,
        });
      }

      await tx
        .update(cases)
        .set({
          lastMessageId: data.messageId ?? undefined,
          version: sql`${cases.version} + 1`,
        })
        .where(eq(cases.id, data.caseId));

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'EMAIL_RECEIVED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.receivedAt,
        afterJson: { emailId: data.emailId, messageIdHash: data.messageIdHash },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });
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
