import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@pqr/shared';
import type { Clock } from '../../infra/clock.js';
import { conflict } from '../../infra/http/errors.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import { sha256Hex } from './mail-parser.js';
import type {
  AttachmentStorage,
  IngestRunResult,
  MailIngestRepository,
  MailSource,
  ParsedInboundEmail,
} from './mail-ingest.types.js';

export interface MailIngestServiceDeps {
  source: MailSource;
  repository: MailIngestRepository;
  storage: AttachmentStorage;
  audit: AuditWriter;
  clock: Clock;
  maxMessagesPerRun: number;
}

function safeExtension(filename: string): string {
  const match = filename.toLowerCase().match(/(\.[a-z0-9]{1,10})$/);
  return match?.[1] ?? '';
}

function validDateOrNull(value: Date | null): Date | null {
  return value && !Number.isNaN(value.getTime()) ? value : null;
}

/**
 * Ingesta IMAP provisional disparada manualmente (endpoint), alineada con el
 * ADR-007: cursor UID por buzón, idempotencia por Message-ID con huella de
 * respaldo, crudo .eml y adjuntos en almacenamiento local y casos en
 * cuarentena «por clasificar». El worker programado reemplazará el disparo.
 */
export class MailIngestService {
  private readonly source: MailSource;
  private readonly repository: MailIngestRepository;
  private readonly storage: AttachmentStorage;
  private readonly audit: AuditWriter;
  private readonly clock: Clock;
  private readonly maxMessagesPerRun: number;

  constructor(deps: MailIngestServiceDeps) {
    this.source = deps.source;
    this.repository = deps.repository;
    this.storage = deps.storage;
    this.audit = deps.audit;
    this.clock = deps.clock;
    this.maxMessagesPerRun = Math.max(1, Math.trunc(deps.maxMessagesPerRun));
  }

  async run(actor: AuthUser, context: AuditContext): Promise<IngestRunResult> {
    if (!this.source.isConfigured) {
      throw conflict(
        'Ingesta IMAP no configurada: define IMAP_HOST, IMAP_USER e IMAP_PASSWORD en el entorno',
      );
    }

    const mailbox = await this.repository.ensureMailbox(this.source.mailboxEmail);
    const uidValidity = await this.source.getUidValidity();
    const sinceUid = mailbox.uidValidity === uidValidity ? mailbox.lastUid : 0;

    const messages = await this.source.listNewMessages(sinceUid, this.maxMessagesPerRun);
    messages.sort((a, b) => a.uid - b.uid);

    let created = 0;
    let attached = 0;
    let duplicates = 0;
    let failed = 0;
    let lastUid = mailbox.lastUid;

    for (const message of messages) {
      try {
        const outcome = await this.ingestMessage(message, mailbox.id, actor, context);
        if (outcome === 'created') created += 1;
        else if (outcome === 'attached') attached += 1;
        else duplicates += 1;
        lastUid = Math.max(lastUid, message.uid);
        await this.repository.updateCursor(mailbox.id, uidValidity, lastUid, this.clock.now());
      } catch {
        failed += 1;
        break; // No avanzar el cursor sobre un mensaje fallido.
      }
    }

    const result: IngestRunResult = {
      scanned: messages.length,
      created,
      attached,
      duplicates,
      failed,
      limit: this.maxMessagesPerRun,
      hasMore: messages.length >= this.maxMessagesPerRun,
      mailboxEmail: this.source.mailboxEmail,
      lastUid,
    };

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'EMAIL_INGEST_RUN',
      entityType: 'mailbox',
      entityId: mailbox.id,
      after: result,
      ...context,
    });

    return result;
  }

  private async ingestMessage(
    message: ParsedInboundEmail,
    mailboxId: string,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<'created' | 'attached' | 'duplicate'> {
    const fingerprint = sha256Hex(
      [
        message.fromEmail,
        (message.dateHeader ?? message.internalDate)?.toISOString() ?? '',
        message.subject ?? '',
        message.text ?? '',
      ].join('|'),
    );
    const messageIdHash = sha256Hex(message.messageId ?? fingerprint);

    if (await this.repository.messageExists(mailboxId, messageIdHash)) {
      return 'duplicate';
    }

    // Hilo: si el correo responde a un caso conocido (In-Reply-To/References
    // contra último mensaje, raíz, correos previos o respuestas enviadas),
    // se adjunta a ese caso en vez de crear uno nuevo.
    const candidateIds = [
      message.inReplyTo,
      ...(message.references ? message.references.split(/\s+/) : []),
    ].filter((value): value is string => Boolean(value?.trim()));
    const existingCaseId = candidateIds.length
      ? await this.repository.findCaseIdByAnyMessageId(candidateIds)
      : null;

    const caseId = existingCaseId ?? randomUUID();
    const subject = message.subject?.trim() ? message.subject.trim() : '(Sin asunto)';
    const receivedAt =
      validDateOrNull(message.internalDate) ??
      validDateOrNull(message.dateHeader) ??
      this.clock.now();
    const dateHeader = validDateOrNull(message.dateHeader) ?? receivedAt;

    // Crudo .eml y adjuntos se escriben antes de la transacción (ADR-007).
    const rawPath = `${caseId}/raw.eml`;
    await this.storage.save(rawPath, message.raw);

    const attachments = [];
    for (const attachment of message.attachments) {
      const storageKey = `${caseId}/${randomUUID()}${safeExtension(attachment.filename)}`;
      await this.storage.save(storageKey, attachment.content);
      attachments.push({
        id: randomUUID(),
        filename: attachment.filename.slice(0, 255),
        contentType: attachment.contentType.slice(0, 120),
        sizeBytes: attachment.content.length,
        storageKey,
        sha256: sha256Hex(attachment.content),
      });
    }

    const data: Parameters<MailIngestRepository['createIngestedCase']>[0] = {
      emailId: randomUUID(),
      caseId,
      mailboxId,
      subject: subject.slice(0, 500),
      senderEmail: message.fromEmail.slice(0, 254),
      senderName: message.fromName?.slice(0, 160) ?? null,
      receivedAt,
      dateHeader,
      messageId: message.messageId?.slice(0, 998) ?? null,
      messageIdHash,
      fingerprint,
      inReplyTo: message.inReplyTo?.slice(0, 998) ?? null,
      references: message.references,
      to: message.to,
      cc: message.cc,
      text: message.text,
      html: message.html,
      rawPath,
      attachments,
      actorUserId: actor.id,
      actorRole: actor.role,
      context,
    };

    if (existingCaseId) {
      await this.repository.attachEmailToCase(data);
      return 'attached';
    }

    await this.repository.createIngestedCase(data);
    return 'created';
  }
}
