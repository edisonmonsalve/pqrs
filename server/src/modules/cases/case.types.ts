import type {
  CaseRisk,
  CaseStatus,
  ClientDto,
  PqrTypeDto,
  ResponseAttachmentRef,
  Role,
  StoredMailFields,
} from '@pqr/shared';
import type { AuditContext } from '../audit/audit.types.js';

export type { ClientDto, PqrTypeDto, ResponseAttachmentRef, StoredMailFields };

export interface CaseRecord {
  id: string;
  radicado: string | null;
  clientId: string | null;
  clientName: string | null;
  pqrTypeId: string | null;
  pqrTypeName: string | null;
  status: CaseStatus;
  classificationStatus: 'PENDING' | 'CLASSIFIED';
  origin: 'EMAIL' | 'MANUAL' | 'MIGRATED';
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  subject: string;
  senderEmail: string;
  senderName: string | null;
  receivedAt: Date;
  deadlineAt: Date | null;
  internalGoalAt: Date | null;
  closedAt: Date | null;
  reopenedAt: Date | null;
  mailFields: StoredMailFields | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ResponseTemplateRecord {
  id: string;
  clientId: string | null;
  clientName: string | null;
  clientCode: string | null;
  pqrTypeId: string | null;
  pqrTypeName: string | null;
  pqrTypeCode: string | null;
  name: string;
  subject: string;
  body: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CaseEventRecord {
  id: number;
  eventType: string;
  actorUserId: string | null;
  actorRole: Role | null;
  occurredAt: Date;
  before: unknown;
  after: unknown;
  metadata: unknown;
}

export interface CaseNoteRecord {
  id: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: Date;
}

export interface CaseAttachmentRecord {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface StoredCaseFile {
  filename: string;
  contentType: string;
  storageKey: string;
}

export interface CaseEmailRecord {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  fromEmail: string;
  fromName: string | null;
  to: string[];
  cc: string[];
  subject: string;
  bodyText: string | null;
  hasHtml: boolean;
  messageId: string | null;
  inReplyTo: string | null;
  sentAt: Date | null;
  receivedAt: Date | null;
  createdAt: Date;
  attachmentCount: number;
  attachments: CaseAttachmentRecord[];
}

export interface CaseAssignmentRecord {
  id: string;
  assigneeId: string;
  assigneeName: string | null;
  assignedById: string | null;
  reason: string | null;
  assignedAt: Date;
  unassignedAt: Date | null;
}

export interface AssignableUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface SlaRuleRecord {
  businessDays: number;
  internalGoalDays: number;
}

export interface ListCasesParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: CaseStatus;
  clientId?: string;
  pqrTypeId?: string;
  assigneeId?: string;
  classificationStatus?: 'PENDING' | 'CLASSIFIED';
  risk?: CaseRisk;
  origin?: 'EMAIL' | 'MANUAL' | 'MIGRATED';
  sort?: 'deadline' | 'recent' | 'oldest' | 'activity';
  from?: string;
  to?: string;
  unassigned?: boolean;
  unreadOnly?: boolean;
  unreadByUserId?: string;
  /** Solo casos con correos entrantes posteriores a la lectura del usuario. */
  newEmailsOnly?: boolean;
  newEmailsByUserId?: string;
}

/** Estadísticas agregadas del hilo para un caso (ADR-038). */
export interface CaseThreadStatsRecord {
  caseId: string;
  inboundCount: number;
  sentResponseCount: number;
  lastInboundAt: Date | null;
  lastSentResponseAt: Date | null;
  newEmailCount: number;
}

export interface CaseResponseRecord {
  id: string;
  authorId: string;
  authorName: string | null;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'SENT' | 'FAILED';
  subject: string;
  bodyText: string | null;
  recipients: string[];
  cc: string[];
  attachments: ResponseAttachmentRef[];
  sentAt: Date | null;
  providerMessageId: string | null;
  failureReason: string | null;
  createdAt: Date;
}

export interface AddNoteEventData {
  actorRole: Role;
  at: Date;
  context: AuditContext;
}

export interface CreateCaseResponseData {
  id: string;
  caseId: string;
  authorId: string;
  actorRole: Role;
  subject: string;
  bodyText: string;
  recipients: string[];
  cc: string[];
  attachments: ResponseAttachmentRef[];
  at: Date;
  context: AuditContext;
}

export interface MarkResponseSentData {
  responseId: string;
  caseId: string;
  actorUserId: string;
  actorRole: Role;
  providerMessageId: string;
  at: Date;
  context: AuditContext;
}

export interface MarkResponseFailedData {
  responseId: string;
  caseId: string;
  actorUserId: string;
  actorRole: Role;
  reason: string;
  at: Date;
  context: AuditContext;
}

export interface ThreadHeaders {
  lastMessageId: string | null;
  threadRootMessageId: string | null;
}

export interface ClassifyCaseData {
  caseId: string;
  clientId: string;
  pqrTypeId: string;
  radicado: string;
  deadlineAt: Date | null;
  internalGoalAt: Date | null;
  actorUserId: string | null;
  actorRole: Role | null;
  classificationOrigin?: 'MANUAL' | 'AUTO';
  signals?: string[];
  at: Date;
  context: AuditContext;
}

export interface CreateMigratedCaseData {
  id: string;
  rowNumber: number;
  status: CaseStatus;
  clientId: string | null;
  pqrTypeId: string | null;
  assigneeId: string | null;
  radicado: string | null;
  classificationStatus: 'PENDING' | 'CLASSIFIED';
  subject: string;
  senderEmail: string;
  senderName: string | null;
  receivedAt: Date;
  deadlineAt: Date | null;
  internalGoalAt: Date | null;
  closedAt: Date | null;
  description: string | null;
  actorUserId: string;
  actorRole: Role;
  context: AuditContext;
}

export interface ListCasesResult {
  items: CaseRecord[];
  total: number;
}

export interface CreateCaseData {
  id: string;
  radicado: string;
  clientId: string;
  pqrTypeId: string;
  subject: string;
  senderEmail: string;
  senderName: string | null;
  receivedAt: Date;
  deadlineAt: Date | null;
  internalGoalAt: Date | null;
  actorUserId: string;
  actorRole: Role;
  context: AuditContext;
}

export interface AssignCaseData {
  caseId: string;
  assigneeId: string;
  assignedById: string | null;
  actorRole: Role | null;
  reason: string | null;
  nextStatus: CaseStatus;
  previousAssigneeId: string | null;
  at: Date;
  context: AuditContext;
}

export interface TransitionCaseData {
  caseId: string;
  toStatus: CaseStatus;
  actorUserId: string | null;
  actorRole: Role | null;
  note: string | null;
  closedAt?: Date;
  reopenedAt?: Date;
  at: Date;
  context: AuditContext;
}

export interface CreateClientData {
  id: string;
  name: string;
  code: string;
  radicadoFormat: string;
}

export interface CreatePqrTypeData {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface CreateAlertData {
  id: string;
  caseId: string;
  threshold: '70' | '100' | 'OVERDUE';
  dedupeKey: string;
  notificationUserId: string | null;
  notificationTitle: string | null;
  notificationBody: string | null;
}

export interface CaseRepository {
  findById(id: string): Promise<CaseRecord | null>;
  list(params: ListCasesParams): Promise<ListCasesResult>;
  nextRadicado(clientId: string, year: number): Promise<number>;
  create(data: CreateCaseData): Promise<CaseRecord>;
  addNote(
    caseId: string,
    authorId: string,
    body: string,
    event?: AddNoteEventData,
  ): Promise<CaseNoteRecord>;
  createResponseDraft(data: CreateCaseResponseData): Promise<void>;
  markResponseSent(data: MarkResponseSentData): Promise<void>;
  markResponseFailed(data: MarkResponseFailedData): Promise<void>;
  getThreadHeaders(caseId: string): Promise<ThreadHeaders>;
  listResponses(caseId: string): Promise<CaseResponseRecord[]>;
  listEmails(caseId: string): Promise<CaseEmailRecord[]>;
  findAttachment(
    caseId: string,
    emailId: string,
    attachmentId: string,
  ): Promise<StoredCaseFile | null>;
  findRawEmail(caseId: string, emailId: string): Promise<StoredCaseFile | null>;
  findEmailHtmlPath(caseId: string, emailId: string): Promise<{ storageKey: string | null } | null>;
  countSentResponses(caseId: string): Promise<number>;
  listOpenCases(): Promise<CaseRecord[]>;
  createAlertIfAbsent(data: CreateAlertData): Promise<boolean>;
  classify(data: ClassifyCaseData): Promise<CaseRecord>;
  assign(data: AssignCaseData): Promise<CaseRecord>;
  transition(data: TransitionCaseData): Promise<CaseRecord>;
  listEvents(caseId: string): Promise<CaseEventRecord[]>;
  listNotes(caseId: string): Promise<CaseNoteRecord[]>;
  listAssignments(caseId: string): Promise<CaseAssignmentRecord[]>;
  findClientById(id: string): Promise<ClientDto | null>;
  findClientByCode(code: string): Promise<ClientDto | null>;
  listClients(): Promise<ClientDto[]>;
  createClient(data: CreateClientData): Promise<ClientDto>;
  findPqrTypeById(id: string): Promise<PqrTypeDto | null>;
  findPqrTypeByCode(code: string): Promise<PqrTypeDto | null>;
  listPqrTypes(): Promise<PqrTypeDto[]>;
  createPqrType(data: CreatePqrTypeData): Promise<PqrTypeDto>;
  findActiveUser(id: string): Promise<AssignableUserRecord | null>;
  listAssignableUsers(): Promise<AssignableUserRecord[]>;
  findSlaRule(
    clientId: string,
    pqrTypeId: string,
    onDateKey: string,
  ): Promise<SlaRuleRecord | null>;
  getSettingNumber(key: string): Promise<number | null>;
  getSettingJson(key: string): Promise<unknown | null>;
  setSettingJson(key: string, value: unknown, updatedById: string | null): Promise<void>;
  listHolidayKeys(fromYear: number, toYear: number): Promise<string[]>;
  findResponseTemplateById(id: string): Promise<ResponseTemplateRecord | null>;
  listActiveResponseTemplatesForCase(
    clientId: string | null,
    pqrTypeId: string | null,
  ): Promise<ResponseTemplateRecord[]>;
  findByRadicado(radicado: string): Promise<{ id: string } | null>;
  listReadCaseIds(userId: string, caseIds: string[]): Promise<string[]>;
  getCaseReadAt(userId: string, caseId: string): Promise<Date | null>;
  markCaseRead(userId: string, caseId: string, at: Date): Promise<void>;
  threadStats(caseIds: string[], viewerUserId?: string): Promise<CaseThreadStatsRecord[]>;
  createMigratedCase(data: CreateMigratedCaseData): Promise<CaseRecord>;
}
