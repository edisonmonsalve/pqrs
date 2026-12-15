import { randomUUID } from 'node:crypto';
import type { Clock } from '../../infra/clock.js';
import { isDuplicateEntryError } from '../../infra/db/errors.js';
import { conflict } from '../../infra/http/errors.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import {
  blobStorageKey,
  extensionForContentType,
  normalizeContentId,
  rewriteCidReferences,
  rewriteInlineImages,
} from './mail-assets.js';
import { extractMailFields } from './mail-fields.js';
import { sha256Hex } from './mail-parser.js';
import { suggestClassification } from '../cases/case-classifier.js';
import type {
  AlertsPort,
  AttachmentStorage,
  AutoClassifierPort,
  ClassificationParamsProvider,
  IngestActor,
  IngestRunResult,
  MailIngestRepository,
  MailSource,
  ParsedInboundEmail,
} from './mail-ingest.types.js';

/** Actor de las corridas del worker programado: sin usuario ni rol. */
export const SYSTEM_INGEST_ACTOR: IngestActor = { id: null, role: null };

export interface MailIngestServiceDeps {
  source: MailSource;
  repository: MailIngestRepository;
  storage: AttachmentStorage;
  audit: AuditWriter;
  clock: Clock;
  maxMessagesPerRun: number;
  /** Clasificación automática tras crear el caso (RF-07); opcional en pruebas. */
  autoClassifier?: AutoClassifierPort;
  /** Parámetros vigentes editables en la interfaz (ADR-019); defectos si falta. */
  classificationParamsProvider?: ClassificationParamsProvider;
  /** Evaluación de alertas tras cada corrida (ADR-025); opcional en pruebas. */
  alertsPort?: AlertsPort;
}

interface PreparedAttachment {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
  sha256: string;
  content: Buffer;
}

function validDateOrNull(value: Date | null): Date | null {
  return value && !Number.isNaN(value.getTime()) ? value : null;
}

/**
 * Ingesta IMAP alineada con el ADR-007: cursor UID por buzón, idempotencia
 * por Message-ID con huella de respaldo, crudo .eml y adjuntos en
 * almacenamiento local y casos en cuarentena «por clasificar». Se dispara
 * manualmente (endpoint) o desde el worker programado (SYSTEM_INGEST_ACTOR,
 * ver ADR-012); la auditoría distingue el origen (MANUAL/SCHEDULED).
 */
export class MailIngestService {
  private readonly source: MailSource;
  private readonly repository: MailIngestRepository;
  private readonly storage: AttachmentStorage;
  private readonly audit: AuditWriter;
  private readonly clock: Clock;
  private readonly maxMessagesPerRun: number;
  private readonly autoClassifier: AutoClassifierPort | null;
  private readonly classificationParamsProvider: ClassificationParamsProvider | null;
  private readonly alertsPort: AlertsPort | null;

  constructor(deps: MailIngestServiceDeps) {
    this.source = deps.source;
    this.repository = deps.repository;
    this.storage = deps.storage;
    this.audit = deps.audit;
    this.clock = deps.clock;
    this.maxMessagesPerRun = Math.max(1, Math.trunc(deps.maxMessagesPerRun));
    this.autoClassifier = deps.autoClassifier ?? null;
    this.classificationParamsProvider = deps.classificationParamsProvider ?? null;
    this.alertsPort = deps.alertsPort ?? null;
  }

  get isConfigured(): boolean {
    return this.source.isConfigured;
  }

  async run(actor: IngestActor, context: AuditContext): Promise<IngestRunResult> {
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

    // Las corridas programadas sin mensajes nuevos no se auditan: con el
    // polling del worker (cada 120 s) llenarían el visor de ruido vacío.
    // El disparo manual sí se audita siempre (alguien pidió sincronizar).
    const isScheduledEmptyRun = actor.id === null && result.scanned === 0;
    if (!isScheduledEmptyRun) {
      await this.audit.record({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'EMAIL_INGEST_RUN',
        entityType: 'mailbox',
        entityId: mailbox.id,
        after: { ...result, origin: actor.id ? 'MANUAL' : 'SCHEDULED' },
        ...context,
      });
    }

    // Alertas automáticas tras cada corrida (ADR-025): el riesgo evoluciona
    // con el tiempo aunque no llegue correo nuevo. Un fallo aquí no invalida
    // la ingesta ya confirmada ni el avance del cursor.
    if (this.alertsPort) {
      try {
        await this.alertsPort.generateAlerts(actor, context);
      } catch {
        // La evaluación manual/programada externa sigue disponible.
      }
    }

    return result;
  }

  private async cleanupFiles(ownedKeys: string[], blobKeys: string[]): Promise<void> {
    await Promise.allSettled(ownedKeys.map((storageKey) => this.storage.remove(storageKey)));
    if (blobKeys.length === 0) return;

    try {
      const referenced = new Set(await this.repository.findReferencedAttachmentKeys(blobKeys));
      await Promise.allSettled(
        blobKeys
          .filter((storageKey) => !referenced.has(storageKey))
          .map((storageKey) => this.storage.remove(storageKey)),
      );
    } catch {
      // Si no se puede verificar si el blob es compartido, es preferible
      // conservarlo antes que romper adjuntos de correos ya confirmados.
    }
  }

  private async ingestMessage(
    message: ParsedInboundEmail,
    mailboxId: string,
    actor: IngestActor,
    context: AuditContext,
  ): Promise<'created' | 'attached' | 'duplicate'> {
    const fingerprint = sha256Hex(
      [
        message.fromEmail,
        (message.dateHeader ?? message.internalDate)?.toISOString() ?? '',
        message.subject ?? '',
        message.text ?? message.html ?? '',
      ].join('|'),
    );
    const messageIdHash = sha256Hex(message.messageId ?? fingerprint);

    if (await this.repository.messageExists(mailboxId, messageIdHash, fingerprint)) {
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
    const emailId = randomUUID();
    const subject = message.subject?.trim() ? message.subject.trim() : '(Sin asunto)';
    const receivedAt =
      validDateOrNull(message.internalDate) ??
      validDateOrNull(message.dateHeader) ??
      this.clock.now();
    const dateHeader = validDateOrNull(message.dateHeader) ?? receivedAt;

    const prepared: PreparedAttachment[] = [];
    const bySha = new Map<string, PreparedAttachment>();
    const byContentId = new Map<string, PreparedAttachment>();

    const registerAttachment = (input: {
      filename: string;
      contentType: string;
      content: Buffer;
      contentId?: string | null;
    }): PreparedAttachment => {
      const sha256 = sha256Hex(input.content);
      const record: PreparedAttachment = {
        id: randomUUID(),
        filename: (input.filename.trim() || 'adjunto-sin-nombre').slice(0, 255),
        contentType: (input.contentType.trim() || 'application/octet-stream').slice(0, 120),
        sizeBytes: input.content.length,
        storageKey: blobStorageKey(sha256),
        sha256,
        content: input.content,
      };
      prepared.push(record);
      if (!bySha.has(sha256)) bySha.set(sha256, record);
      const contentId = normalizeContentId(input.contentId);
      if (contentId && !byContentId.has(contentId)) byContentId.set(contentId, record);
      return record;
    };

    for (const attachment of message.attachments) {
      registerAttachment(attachment);
    }

    let html = message.html?.length ? message.html : null;
    if (html) {
      if (byContentId.size > 0) {
        html = rewriteCidReferences(
          html,
          (contentId) => byContentId.get(contentId)?.id ?? null,
        ).html;
      }
      html = rewriteInlineImages(html, (asset) => {
        const existing = bySha.get(asset.sha256);
        if (existing) return existing.id;
        // Imagen embebida que el proveedor no expuso como parte separada:
        // se registra como adjunto y se comparte el mismo blob por contenido.
        return registerAttachment({
          filename: `inline-${asset.sha256.slice(0, 12)}.${extensionForContentType(asset.contentType)}`,
          contentType: asset.contentType,
          content: asset.content,
        }).id;
      }).html;
    }

    // El crudo .eml, el HTML normalizado y los blobs de adjuntos se escriben
    // antes de la transacción (ADR-007) y se limpian si la transacción falla.
    // Los adjuntos usan una clave compartida por SHA-256: el mismo logo o
    // imagen en varios correos ocupa un solo archivo. Cada correo conserva su
    // propio .eml/.html para que una respuesta del hilo no pise al original.
    const rawPath = `${caseId}/${emailId}.eml`;
    const bodyHtmlPath = html ? `${caseId}/${emailId}.html` : null;
    const ownedKeys = bodyHtmlPath ? [rawPath, bodyHtmlPath] : [rawPath];
    const writtenBlobKeys: string[] = [];
    const uniqueBlobs = new Map<string, Buffer>();
    for (const record of prepared) {
      if (!uniqueBlobs.has(record.storageKey)) {
        uniqueBlobs.set(record.storageKey, record.content);
      }
    }

    try {
      await this.storage.save(rawPath, message.raw);

      if (html && bodyHtmlPath) {
        await this.storage.save(bodyHtmlPath, Buffer.from(html, 'utf8'));
      }

      for (const [storageKey, content] of uniqueBlobs) {
        writtenBlobKeys.push(storageKey);
        await this.storage.save(storageKey, content);
      }

      // RF-03: campos etiquetados del cuerpo (formato Acuacar); null si el
      // correo no trae ninguno reconocible.
      const extraction = extractMailFields({ text: message.text, html: message.html });

      const data: Parameters<MailIngestRepository['createIngestedCase']>[0] = {
        emailId,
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
        bodyHtmlPath,
        rawPath,
        attachments: prepared.map((record) => ({
          id: record.id,
          filename: record.filename,
          contentType: record.contentType,
          sizeBytes: record.sizeBytes,
          storageKey: record.storageKey,
          sha256: record.sha256,
        })),
        actorUserId: actor.id,
        actorRole: actor.role,
        mailFields: extraction.hasAny ? extraction.fields : null,
        context,
      };

      if (existingCaseId) {
        await this.repository.attachEmailToCase(data);
        return 'attached';
      }

      await this.repository.createIngestedCase(data);

      // Clasificación automática (RF-07): solo con cliente y tipo sugeridos
      // sin ambigüedad. Un fallo aquí no invalida la ingesta: el caso queda
      // pendiente para clasificación manual y sus archivos ya están guardados.
      if (this.autoClassifier) {
        try {
          const classificationParams = this.classificationParamsProvider
            ? await this.classificationParamsProvider()
            : undefined;
          const suggestion = suggestClassification(
            {
              subject,
              bodyText: message.text,
              html: message.html,
              fromEmail: message.fromEmail,
              mailboxEmail: this.source.mailboxEmail,
              mailFields: data.mailFields,
            },
            classificationParams,
          );
          if (suggestion.clientCode && suggestion.pqrTypeCode) {
            await this.autoClassifier.classifyAutomatically(
              caseId,
              {
                clientCode: suggestion.clientCode,
                pqrTypeCode: suggestion.pqrTypeCode,
                signals: suggestion.signals,
              },
              context,
            );
          }
        } catch {
          // Depositado en «por clasificar»: la revisión manual lo cubre.
        }
      }

      return 'created';
    } catch (error) {
      await this.cleanupFiles(ownedKeys, writtenBlobKeys);
      if (isDuplicateEntryError(error)) {
        return 'duplicate';
      }
      throw error;
    }
  }
}
