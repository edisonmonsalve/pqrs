import type { AuditContext } from '../audit/audit.types.js';
import type { ClassificationParams, Role, StoredMailFields } from '@pqr/shared';

export interface ParsedAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
  contentId?: string | null;
}

export interface ParsedInboundEmail {
  uid: number;
  messageId: string | null;
  subject: string | null;
  fromEmail: string;
  fromName: string | null;
  to: string[];
  cc: string[];
  dateHeader: Date | null;
  internalDate: Date | null;
  text: string | null;
  html: string | null;
  inReplyTo: string | null;
  references: string | null;
  attachments: ParsedAttachment[];
  raw: Buffer;
}

/** Fuente de correo: fetches nuevos mensajes del buzón (adaptador IMAP real o falso en pruebas). */
export interface MailSource {
  readonly isConfigured: boolean;
  readonly mailboxEmail: string;
  getUidValidity(): Promise<number>;
  listNewMessages(sinceUid: number, limit?: number): Promise<ParsedInboundEmail[]>;
}

export interface AttachmentStorage {
  save(storageKey: string, content: Buffer): Promise<void>;
  read(storageKey: string): Promise<Buffer>;
  remove(storageKey: string): Promise<void>;
}

export interface MailboxRecord {
  id: string;
  email: string;
  uidValidity: number;
  lastUid: number;
}

export interface NewIngestedCaseData {
  emailId: string;
  caseId: string;
  mailboxId: string;
  subject: string;
  senderEmail: string;
  senderName: string | null;
  receivedAt: Date;
  dateHeader: Date;
  messageId: string | null;
  messageIdHash: string;
  fingerprint: string;
  inReplyTo: string | null;
  references: string | null;
  to: string[];
  cc: string[];
  text: string | null;
  bodyHtmlPath: string | null;
  rawPath: string | null;
  attachments: Array<{
    id: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
    storageKey: string;
    sha256: string;
  }>;
  actorUserId: string | null;
  actorRole: Role | null;
  /** Campos etiquetados extraídos del correo (RF-03); null si no se reconoció ninguno. */
  mailFields: StoredMailFields | null;
  context: AuditContext;
}

/**
 * Quién dispara una corrida de ingesta: un usuario autenticado (disparo
 * manual) o el sistema (worker programado, sin usuario: ambos campos nulos).
 */
export interface IngestActor {
  id: string | null;
  role: Role | null;
}

export type ClassificationParamsProvider = () => Promise<ClassificationParams>;

/** Puerto de alertas automáticas tras cada corrida (ADR-025). */
export interface AlertsPort {
  generateAlerts(actor: IngestActor, context: AuditContext): Promise<unknown>;
}

/** Puerto de clasificación automática (RF-07) que la ingesta invoca tras crear el caso. */
export interface AutoClassifierPort {
  classifyAutomatically(
    caseId: string,
    suggestion: { clientCode: string; pqrTypeCode: string; signals: string[] },
    context: AuditContext,
  ): Promise<boolean>;
}

export interface MailIngestRepository {
  ensureMailbox(email: string): Promise<MailboxRecord>;
  messageExists(mailboxId: string, messageIdHash: string, fingerprint: string): Promise<boolean>;
  findReferencedAttachmentKeys(storageKeys: string[]): Promise<string[]>;
  findCaseIdByAnyMessageId(messageIds: string[]): Promise<string | null>;
  createIngestedCase(data: NewIngestedCaseData): Promise<string>;
  attachEmailToCase(data: NewIngestedCaseData): Promise<void>;
  updateCursor(
    mailboxId: string,
    uidValidity: number,
    lastUid: number,
    syncedAt: Date,
  ): Promise<void>;
}

export interface IngestRunResult {
  scanned: number;
  created: number;
  attached: number;
  duplicates: number;
  failed: number;
  /** Tope de mensajes procesados en esta corrida. */
  limit: number;
  /** true si se alcanzó el tope y puede haber más mensajes pendientes. */
  hasMore: boolean;
  mailboxEmail: string;
  lastUid: number;
}
