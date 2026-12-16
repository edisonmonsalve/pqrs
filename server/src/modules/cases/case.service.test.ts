import type { AuthUser, ClientDto, PqrTypeDto } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import type { Clock } from '../../infra/clock.js';
import type { AuditEventInput, AuditWriter } from '../audit/audit.types.js';
import { formatRadicado, CaseService } from './case.service.js';
import type {
  AssignCaseData,
  AssignableUserRecord,
  CaseAssignmentRecord,
  CaseEventRecord,
  CaseNoteRecord,
  CaseRecord,
  CaseEmailRecord,
  CaseRepository,
  CaseResponseRecord,
  ClassifyCaseData,
  CreateAlertData,
  CreateCaseData,
  CreateCaseResponseData,
  CreateClientData,
  CreateMigratedCaseData,
  CreatePqrTypeData,
  ListCasesParams,
  ListCasesResult,
  MarkResponseFailedData,
  MarkResponseSentData,
  ResponseTemplateRecord,
  SlaRuleRecord,
  ThreadHeaders,
  TransitionCaseData,
} from './case.types.js';
import type { Mailer, OutgoingMail } from '../../infra/mail/mailer.js';

const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const TYPE_ID = '22222222-2222-4222-8222-222222222222';
const ASSIGNEE_ID = '33333333-3333-4333-8333-333333333333';
const ACTOR_ID = '44444444-4444-4444-8444-444444444444';

const fixedClock: Clock = { now: () => new Date('2026-01-02T15:00:00.000Z') };

const coordinator: AuthUser = {
  id: ACTOR_ID,
  email: 'coordinadora@discol.test',
  fullName: 'Coordinadora',
  role: 'COORDINADOR',
  active: true,
  permissions: ['cases:read', 'cases:create', 'cases:assign', 'cases:transition', 'cases:reopen'],
};

const auxiliar: AuthUser = {
  ...coordinator,
  id: '55555555-5555-4555-8555-555555555555',
  email: 'auxiliar@discol.test',
  role: 'AUXILIAR',
  permissions: ['cases:read', 'cases:create', 'cases:transition'],
};

class FakeAudit implements AuditWriter {
  readonly events: AuditEventInput[] = [];
  async record(event: AuditEventInput): Promise<void> {
    this.events.push(event);
  }
}

class FakeCases implements CaseRepository {
  readonly cases = new Map<string, CaseRecord>();
  readonly clients = new Map<string, ClientDto>();
  readonly types = new Map<string, PqrTypeDto>();
  readonly users = new Map<string, AssignableUserRecord>();
  readonly notes: CaseNoteRecord[] = [];
  readonly responses: CaseResponseRecord[] = [];
  readonly responseCaseIds = new Map<string, string>();
  readonly assignments: CaseAssignmentRecord[] = [];
  readonly events: CaseEventRecord[] = [];
  readonly templates = new Map<string, ResponseTemplateRecord>();
  readonly sequences = new Map<string, number>();
  sla: SlaRuleRecord | null = { businessDays: 15, internalGoalDays: 2 };
  private eventId = 0;

  constructor() {
    this.clients.set(CLIENT_ID, {
      id: CLIENT_ID,
      name: 'Acuacar',
      code: 'ACU',
      radicadoFormat: '{prefix}-{year}-{seq:6}',
      active: true,
    });
    this.types.set(TYPE_ID, {
      id: TYPE_ID,
      code: 'PET',
      name: 'Petición',
      description: null,
      active: true,
    });
    this.users.set(ASSIGNEE_ID, {
      id: ASSIGNEE_ID,
      email: 'auxiliar@discol.test',
      fullName: 'Auxiliar de prueba',
      role: 'AUXILIAR',
    });
  }

  private pushEvent(caseId: string, eventType: string, actorUserId: string, at: Date): void {
    this.events.push({
      id: ++this.eventId,
      eventType,
      actorUserId,
      actorRole: 'COORDINADOR',
      occurredAt: at,
      before: null,
      after: null,
      metadata: null,
    });
    void caseId;
  }

  async findById(id: string): Promise<CaseRecord | null> {
    return this.cases.get(id) ?? null;
  }

  async list(params: ListCasesParams): Promise<ListCasesResult> {
    let items = [...this.cases.values()];
    if (params.status) items = items.filter((c) => c.status === params.status);
    if (params.clientId) items = items.filter((c) => c.clientId === params.clientId);
    if (params.pqrTypeId) items = items.filter((c) => c.pqrTypeId === params.pqrTypeId);
    if (params.assigneeId) items = items.filter((c) => c.assigneeId === params.assigneeId);
    if (params.classificationStatus) {
      items = items.filter((c) => c.classificationStatus === params.classificationStatus);
    }
    if (params.origin) items = items.filter((c) => c.origin === params.origin);
    if (params.from) {
      const from = new Date(`${params.from}T00:00:00.000Z`);
      items = items.filter((c) => c.receivedAt >= from);
    }
    if (params.unassigned) items = items.filter((c) => c.assigneeId === null);
    if (params.unreadOnly && params.unreadByUserId) {
      items = items.filter((c) => !this.reads.has(`${params.unreadByUserId}|${c.id}`));
    }
    if (params.newEmailsOnly && params.newEmailsByUserId) {
      items = items.filter((c) => this.countNewEmails(c.id, params.newEmailsByUserId ?? '') > 0);
    }
    if (params.sort === 'deadline') {
      items.sort((a, b) =>
        a.deadlineAt === null && b.deadlineAt === null
          ? b.receivedAt.getTime() - a.receivedAt.getTime()
          : a.deadlineAt === null
            ? 1
            : b.deadlineAt === null
              ? -1
              : a.deadlineAt.getTime() - b.deadlineAt.getTime(),
      );
    } else if (params.sort === 'oldest') {
      items.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    } else if (params.sort === 'activity') {
      items.sort((a, b) => this.lastActivityAt(b).getTime() - this.lastActivityAt(a).getTime());
    } else {
      items.sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
    }
    const total = items.length;
    items = items.slice((params.page - 1) * params.pageSize, params.page * params.pageSize);
    return { items, total };
  }

  async nextRadicado(clientId: string, year: number): Promise<number> {
    const key = `${clientId}-${year}`;
    const next = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, next);
    return next;
  }

  async create(data: CreateCaseData): Promise<CaseRecord> {
    const record: CaseRecord = {
      id: data.id,
      radicado: data.radicado,
      clientId: data.clientId,
      clientName: this.clients.get(data.clientId)?.name ?? null,
      pqrTypeId: data.pqrTypeId,
      pqrTypeName: this.types.get(data.pqrTypeId)?.name ?? null,
      status: 'RADICADA',
      classificationStatus: 'CLASSIFIED',
      origin: 'MANUAL',
      assigneeId: null,
      assigneeName: null,
      assigneeEmail: null,
      subject: data.subject,
      senderEmail: data.senderEmail,
      senderName: data.senderName,
      receivedAt: data.receivedAt,
      deadlineAt: data.deadlineAt,
      internalGoalAt: data.internalGoalAt,
      closedAt: null,
      reopenedAt: null,
      mailFields: null,
      version: 0,
      createdAt: data.receivedAt,
      updatedAt: data.receivedAt,
    };
    this.cases.set(record.id, record);
    this.pushEvent(record.id, 'CREATED', data.actorUserId, data.receivedAt);
    return record;
  }

  async addNote(_caseId: string, authorId: string, body: string): Promise<CaseNoteRecord> {
    const note: CaseNoteRecord = {
      id: `note-${this.notes.length + 1}`,
      authorId,
      authorName: this.users.get(authorId)?.fullName ?? null,
      body,
      createdAt: fixedClock.now(),
    };
    this.notes.push(note);
    return note;
  }

  async assign(data: AssignCaseData): Promise<CaseRecord> {
    const record = this.cases.get(data.caseId);
    if (!record) throw new Error('Caso inexistente en la prueba');
    for (const assignment of this.assignments) {
      if (assignment.assigneeId && !assignment.unassignedAt) {
        assignment.unassignedAt = data.at;
      }
    }
    const assignee = this.users.get(data.assigneeId);
    this.assignments.push({
      id: `assignment-${this.assignments.length + 1}`,
      assigneeId: data.assigneeId,
      assigneeName: assignee?.fullName ?? null,
      assignedById: data.assignedById,
      reason: data.reason,
      assignedAt: data.at,
      unassignedAt: null,
    });
    record.assigneeId = data.assigneeId;
    record.assigneeName = assignee?.fullName ?? null;
    record.assigneeEmail = assignee?.email ?? null;
    record.status = data.nextStatus;
    record.version += 1;
    this.pushEvent(record.id, 'ASSIGNED', data.assignedById, data.at);
    return record;
  }

  async transition(data: TransitionCaseData): Promise<CaseRecord> {
    const record = this.cases.get(data.caseId);
    if (!record) throw new Error('Caso inexistente en la prueba');
    record.status = data.toStatus;
    record.version += 1;
    if (data.closedAt) record.closedAt = data.closedAt;
    if (data.reopenedAt) record.reopenedAt = data.reopenedAt;
    this.pushEvent(record.id, 'STATUS_CHANGED', data.actorUserId, data.at);
    return record;
  }

  lastMessageId: string | null = null;

  async createResponseDraft(data: CreateCaseResponseData): Promise<void> {
    const record: CaseResponseRecord = {
      id: data.id,
      authorId: data.authorId,
      authorName: this.users.get(data.authorId)?.fullName ?? null,
      status: 'DRAFT',
      subject: data.subject,
      bodyText: data.bodyText,
      recipients: data.recipients,
      cc: data.cc,
      attachments: data.attachments,
      sentAt: null,
      providerMessageId: null,
      failureReason: null,
      createdAt: data.at,
    };
    this.responses.push(record);
    this.responseCaseIds.set(record.id, data.caseId);
  }

  async markResponseSent(data: MarkResponseSentData): Promise<void> {
    const record = this.responses.find((response) => response.id === data.responseId);
    if (!record) throw new Error('Respuesta inexistente en la prueba');
    this.responseCaseIds.set(record.id, data.caseId);
    record.status = 'SENT';
    record.sentAt = data.at;
    record.providerMessageId = data.providerMessageId;
    record.failureReason = null;
    this.lastMessageId = data.providerMessageId;
    this.pushEvent(data.caseId, 'RESPONSE_SENT', data.actorUserId, data.at);
  }

  async markResponseFailed(data: MarkResponseFailedData): Promise<void> {
    const record = this.responses.find((response) => response.id === data.responseId);
    if (!record) throw new Error('Respuesta inexistente en la prueba');
    record.status = 'FAILED';
    record.failureReason = data.reason;
    this.pushEvent(data.caseId, 'RESPONSE_FAILED', data.actorUserId, data.at);
  }

  async getThreadHeaders(): Promise<ThreadHeaders> {
    return { lastMessageId: this.lastMessageId, threadRootMessageId: this.lastMessageId };
  }

  async listResponses(caseId: string): Promise<CaseResponseRecord[]> {
    return this.responses.filter((response) => this.responseCaseIds.get(response.id) === caseId);
  }

  readonly emailsByCase = new Map<string, CaseEmailRecord[]>();

  async listEmails(caseId: string): Promise<CaseEmailRecord[]> {
    return this.emailsByCase.get(caseId) ?? [];
  }

  readonly storedFiles = new Map<
    string,
    { filename: string; contentType: string; storageKey: string }
  >();
  readonly rawFiles = new Map<
    string,
    { filename: string; contentType: string; storageKey: string }
  >();

  async findAttachment(
    caseId: string,
    emailId: string,
    attachmentId: string,
  ): Promise<{ filename: string; contentType: string; storageKey: string } | null> {
    return this.storedFiles.get(`${caseId}|${emailId}|${attachmentId}`) ?? null;
  }

  async findRawEmail(
    caseId: string,
    emailId: string,
  ): Promise<{ filename: string; contentType: string; storageKey: string } | null> {
    return this.rawFiles.get(`${caseId}|${emailId}`) ?? null;
  }

  readonly emailHtmlPaths = new Map<string, string>();

  async findEmailHtmlPath(
    caseId: string,
    emailId: string,
  ): Promise<{ storageKey: string | null } | null> {
    const storageKey = this.emailHtmlPaths.get(`${caseId}|${emailId}`);
    return storageKey === undefined ? null : { storageKey };
  }

  async countSentResponses(caseId: string): Promise<number> {
    return this.responses.filter(
      (response) => response.status === 'SENT' && this.responseCaseIds.get(response.id) === caseId,
    ).length;
  }

  async classify(data: ClassifyCaseData): Promise<CaseRecord> {
    const record = this.cases.get(data.caseId);
    if (!record) throw new Error('Caso inexistente en la prueba');
    record.clientId = data.clientId;
    record.clientName = this.clients.get(data.clientId)?.name ?? null;
    record.pqrTypeId = data.pqrTypeId;
    record.pqrTypeName = this.types.get(data.pqrTypeId)?.name ?? null;
    record.classificationStatus = 'CLASSIFIED';
    record.radicado = data.radicado;
    record.deadlineAt = data.deadlineAt;
    record.internalGoalAt = data.internalGoalAt;
    record.version += 1;
    this.pushEvent(record.id, 'CLASSIFIED', data.actorUserId, data.at);
    return record;
  }

  readonly reads = new Map<string, Date>();

  async listReadCaseIds(userId: string, caseIds: string[]): Promise<string[]> {
    return caseIds.filter((caseId) => this.reads.has(`${userId}|${caseId}`));
  }

  async getCaseReadAt(userId: string, caseId: string): Promise<Date | null> {
    return this.reads.get(`${userId}|${caseId}`) ?? null;
  }

  async markCaseRead(userId: string, caseId: string, at: Date): Promise<void> {
    this.reads.set(`${userId}|${caseId}`, at);
  }

  private inboundEffectiveAt(email: CaseEmailRecord): Date {
    return email.receivedAt ?? email.sentAt ?? email.createdAt;
  }

  private countNewEmails(caseId: string, userId: string): number {
    const readAt = this.reads.get(`${userId}|${caseId}`);
    if (!readAt) return 0;
    return (this.emailsByCase.get(caseId) ?? []).filter(
      (email) =>
        email.direction === 'INBOUND' &&
        this.inboundEffectiveAt(email).getTime() > readAt.getTime(),
    ).length;
  }

  private lastSentResponseAt(caseId: string): Date | null {
    let max: Date | null = null;
    for (const response of this.responses) {
      if (this.responseCaseIds.get(response.id) !== caseId || response.status !== 'SENT') continue;
      const at = response.sentAt ?? response.createdAt;
      if (!max || at.getTime() > max.getTime()) max = at;
    }
    return max;
  }

  private lastActivityAt(record: CaseRecord): Date {
    let max = record.receivedAt;
    for (const email of this.emailsByCase.get(record.id) ?? []) {
      if (email.direction !== 'INBOUND') continue;
      const at = this.inboundEffectiveAt(email);
      if (at.getTime() > max.getTime()) max = at;
    }
    const sentAt = this.lastSentResponseAt(record.id);
    if (sentAt && sentAt.getTime() > max.getTime()) max = sentAt;
    return max;
  }

  async threadStats(caseIds: string[], viewerUserId?: string) {
    return caseIds.map((caseId) => {
      const inbound = (this.emailsByCase.get(caseId) ?? []).filter(
        (email) => email.direction === 'INBOUND',
      );
      const sent = this.responses.filter(
        (response) =>
          response.status === 'SENT' && this.responseCaseIds.get(response.id) === caseId,
      );
      let lastInboundAt: Date | null = null;
      for (const email of inbound) {
        const at = this.inboundEffectiveAt(email);
        if (!lastInboundAt || at.getTime() > lastInboundAt.getTime()) lastInboundAt = at;
      }
      return {
        caseId,
        inboundCount: inbound.length,
        sentResponseCount: sent.length,
        lastInboundAt,
        lastSentResponseAt: this.lastSentResponseAt(caseId),
        newEmailCount: viewerUserId ? this.countNewEmails(caseId, viewerUserId) : 0,
      };
    });
  }

  async findByRadicado(radicado: string): Promise<{ id: string } | null> {
    const found = [...this.cases.values()].find((record) => record.radicado === radicado);
    return found ? { id: found.id } : null;
  }

  async createMigratedCase(data: CreateMigratedCaseData): Promise<CaseRecord> {
    const record: CaseRecord = {
      id: data.id,
      radicado: data.radicado,
      clientId: data.clientId,
      clientName: data.clientId ? (this.clients.get(data.clientId)?.name ?? null) : null,
      pqrTypeId: data.pqrTypeId,
      pqrTypeName: data.pqrTypeId ? (this.types.get(data.pqrTypeId)?.name ?? null) : null,
      status: data.status,
      classificationStatus: data.classificationStatus,
      origin: 'MIGRATED',
      assigneeId: data.assigneeId,
      assigneeName: data.assigneeId ? (this.users.get(data.assigneeId)?.name ?? null) : null,
      assigneeEmail: data.assigneeId ? (this.users.get(data.assigneeId)?.email ?? null) : null,
      subject: data.subject,
      senderEmail: data.senderEmail,
      senderName: data.senderName,
      receivedAt: data.receivedAt,
      deadlineAt: data.deadlineAt,
      internalGoalAt: data.internalGoalAt,
      closedAt: data.closedAt,
      reopenedAt: null,
      mailFields: null,
      version: 0,
      createdAt: data.receivedAt,
      updatedAt: data.receivedAt,
    };
    this.cases.set(record.id, record);
    if (data.description) {
      this.notes.push({
        id: `note-${this.notes.length + 1}`,
        authorId: data.actorUserId,
        authorName: null,
        body: data.description,
        createdAt: data.receivedAt,
      });
    }
    this.pushEvent(record.id, 'CREATED', data.actorUserId, data.receivedAt);
    return record;
  }

  readonly alertKeys = new Set<string>();

  async listOpenCases(): Promise<CaseRecord[]> {
    return [...this.cases.values()].filter((record) =>
      ['RADICADA', 'ASIGNADA', 'EN_GESTION', 'REABIERTA'].includes(record.status),
    );
  }

  async createAlertIfAbsent(data: CreateAlertData): Promise<boolean> {
    if (this.alertKeys.has(data.dedupeKey)) return false;
    this.alertKeys.add(data.dedupeKey);
    return true;
  }

  async listEvents(): Promise<CaseEventRecord[]> {
    return this.events;
  }

  async listNotes(): Promise<CaseNoteRecord[]> {
    return this.notes;
  }

  async listAssignments(): Promise<CaseAssignmentRecord[]> {
    return this.assignments;
  }

  async findClientById(id: string): Promise<ClientDto | null> {
    return this.clients.get(id) ?? null;
  }

  async findClientByCode(code: string): Promise<ClientDto | null> {
    return [...this.clients.values()].find((c) => c.code === code) ?? null;
  }

  async listClients(): Promise<ClientDto[]> {
    return [...this.clients.values()];
  }

  async createClient(data: CreateClientData): Promise<ClientDto> {
    const client: ClientDto = { ...data, active: true };
    this.clients.set(client.id, client);
    return client;
  }

  async findPqrTypeById(id: string): Promise<PqrTypeDto | null> {
    return this.types.get(id) ?? null;
  }

  async findPqrTypeByCode(code: string): Promise<PqrTypeDto | null> {
    return [...this.types.values()].find((t) => t.code === code) ?? null;
  }

  async listPqrTypes(): Promise<PqrTypeDto[]> {
    return [...this.types.values()];
  }

  async createPqrType(data: CreatePqrTypeData): Promise<PqrTypeDto> {
    const type: PqrTypeDto = { ...data, active: true };
    this.types.set(type.id, type);
    return type;
  }

  async findActiveUser(id: string): Promise<AssignableUserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async listAssignableUsers(): Promise<AssignableUserRecord[]> {
    return [...this.users.values()];
  }

  async findSlaRule(): Promise<SlaRuleRecord | null> {
    return this.sla;
  }

  async getSettingNumber(): Promise<number | null> {
    return 2;
  }

  readonly settings = new Map<string, unknown>();

  async getSettingJson(key: string): Promise<unknown | null> {
    return this.settings.get(key) ?? null;
  }

  async setSettingJson(key: string, value: unknown): Promise<void> {
    this.settings.set(key, value);
  }

  async listHolidayKeys(): Promise<string[]> {
    return [];
  }

  async findResponseTemplateById(id: string): Promise<ResponseTemplateRecord | null> {
    return this.templates.get(id) ?? null;
  }

  async listActiveResponseTemplatesForCase(
    clientId: string | null,
    pqrTypeId: string | null,
  ): Promise<ResponseTemplateRecord[]> {
    const specificity = (row: ResponseTemplateRecord): number =>
      (row.clientId ? 2 : 0) + (row.pqrTypeId ? 1 : 0);
    return [...this.templates.values()]
      .filter((row) => row.active)
      .filter(
        (row) =>
          (row.clientId === null || row.clientId === clientId) &&
          (row.pqrTypeId === null || row.pqrTypeId === pqrTypeId),
      )
      .sort((a, b) => specificity(b) - specificity(a) || a.name.localeCompare(b.name));
  }
}

function makeTemplate(overrides: Partial<ResponseTemplateRecord> = {}): ResponseTemplateRecord {
  const now = new Date('2026-01-10T12:00:00.000Z');
  return {
    id: '66666666-6666-4666-8666-666666666666',
    clientId: CLIENT_ID,
    clientName: 'Acuacar',
    clientCode: 'ACU',
    pqrTypeId: TYPE_ID,
    pqrTypeName: 'Petición',
    pqrTypeCode: 'PET',
    name: 'Respuesta a petición',
    subject: 'Respuesta a su solicitud {{radicado}}',
    body: 'Hola {{nombre}}, respondemos su {{tipo}} radicada el {{fecha}} con vencimiento {{fechaLimite}}.',
    active: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

class FakeMailer implements Mailer {
  readonly configured: boolean;
  readonly messageIdDomain = 'discol.test';
  readonly sent: OutgoingMail[] = [];
  shouldFail = false;

  constructor(configured = true) {
    this.configured = configured;
  }

  async send(mail: OutgoingMail): Promise<void> {
    if (this.shouldFail) throw new Error('connect ECONNREFUSED 127.0.0.1:465');
    this.sent.push(mail);
  }
}

class FakeFiles {
  readonly files = new Map<string, Buffer>();
  async save(storageKey: string, content: Buffer): Promise<void> {
    this.files.set(storageKey, content);
  }
  async read(storageKey: string): Promise<Buffer> {
    const content = this.files.get(storageKey);
    if (!content) throw new Error('Archivo no encontrado en la prueba');
    return content;
  }
  async remove(storageKey: string): Promise<void> {
    this.files.delete(storageKey);
  }
}

function makeService(mailer: FakeMailer = new FakeMailer(), clock: Clock = fixedClock) {
  const repository = new FakeCases();
  const audit = new FakeAudit();
  const files = new FakeFiles();
  const service = new CaseService({
    cases: repository,
    audit,
    clock,
    mailer,
    files,
  });
  return { service, repository, audit, mailer, files };
}

async function createSampleCase(service: CaseService) {
  return service.create(
    {
      clientId: CLIENT_ID,
      pqrTypeId: TYPE_ID,
      subject: 'Solicitud de información sobre mi factura',
      senderEmail: 'ciudadano@example.com',
      senderName: 'María Pérez',
      receivedAt: '2026-01-02T15:00:00.000Z', // viernes
      description: 'El ciudadano solicita el detalle de su factura.',
    },
    coordinator,
    { requestId: 'req-1' },
  );
}

describe('CaseService', () => {
  it('creates a manual case with radicado, business-day deadlines and audits it', async () => {
    const { service, repository, audit } = makeService();

    const created = await createSampleCase(service);

    expect(created.radicado).toBe('ACU-2026-000001');
    expect(created.status).toBe('RADICADA');
    // 15 días hábiles desde el viernes 2026-01-02 = viernes 2026-01-23.
    expect(created.deadlineAt).toBe('2026-01-23T15:00:00.000Z');
    // Meta interna = fecha límite (viernes 2026-01-23) menos 2 días hábiles = miércoles 2026-01-21.
    expect(created.internalGoalAt).toBe('2026-01-21T15:00:00.000Z');
    expect(repository.notes).toHaveLength(1);
    expect(repository.notes[0]?.body).toContain('detalle de su factura');
    expect(audit.events.at(-1)?.action).toBe('CASE_CREATED');
  });

  it('rejects a case for an unknown client', async () => {
    const { service } = makeService();

    await expect(
      service.create(
        {
          clientId: '99999999-9999-4999-8999-999999999999',
          pqrTypeId: TYPE_ID,
          subject: 'Asunto de prueba válido',
          senderEmail: 'ciudadano@example.com',
        },
        coordinator,
        {},
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('assigns a RADICADA case and moves it to ASIGNADA', async () => {
    const { service, repository, audit } = makeService();
    const created = await createSampleCase(service);

    const assigned = await service.assign(
      created.id,
      { assigneeId: ASSIGNEE_ID, reason: 'Por carga de trabajo' },
      coordinator,
      {},
    );

    expect(assigned.status).toBe('ASIGNADA');
    expect(assigned.assigneeId).toBe(ASSIGNEE_ID);
    expect(repository.assignments).toHaveLength(1);
    expect(audit.events.at(-1)?.action).toBe('CASE_ASSIGNED');
  });

  it('does not assign a closed case', async () => {
    const { service, repository } = makeService();
    const created = await createSampleCase(service);
    const stored = repository.cases.get(created.id);
    if (stored) stored.status = 'CERRADA';

    await expect(
      service.assign(created.id, { assigneeId: ASSIGNEE_ID }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects transitions that skip states', async () => {
    const { service } = makeService();
    const created = await createSampleCase(service);

    await expect(
      service.transition(created.id, { toStatus: 'EN_GESTION' }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('requires the reopen permission to reopen a case', async () => {
    const { service, repository } = makeService();
    const created = await createSampleCase(service);
    const stored = repository.cases.get(created.id);
    if (stored) stored.status = 'CERRADA';

    await expect(
      service.transition(created.id, { toStatus: 'REABIERTA' }, auxiliar, {}),
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });

    // Sin motivo, la reapertura se rechaza aunque tenga permiso.
    await expect(
      service.transition(created.id, { toStatus: 'REABIERTA' }, coordinator, {}),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    const reopened = await service.transition(
      created.id,
      { toStatus: 'REABIERTA', note: 'El peticionario aportó información nueva' },
      coordinator,
      {},
    );
    expect(reopened.status).toBe('REABIERTA');
    expect(reopened.reopenedAt).not.toBeNull();
  });

  it('adds a note to an open case and rejects notes on closed cases', async () => {
    const { service, repository, audit } = makeService();
    const created = await createSampleCase(service);

    const note = await service.addNote(
      created.id,
      { body: 'Se contactó al ciudadano por teléfono.' },
      coordinator,
      {},
    );

    expect(note.body).toContain('Se contactó al ciudadano');
    expect(audit.events.at(-1)?.action).toBe('CASE_NOTE_ADDED');

    const stored = repository.cases.get(created.id);
    if (stored) stored.status = 'CERRADA';
    await expect(
      service.addNote(created.id, { body: 'Nota tardía' }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('requires a sent response before transitioning to RESPONDIDA', async () => {
    const { service, repository, audit, mailer } = makeService();
    const created = await createSampleCase(service);
    await service.assign(created.id, { assigneeId: ASSIGNEE_ID }, coordinator, {});
    await service.transition(created.id, { toStatus: 'EN_GESTION' }, coordinator, {});

    await expect(
      service.transition(created.id, { toStatus: 'RESPONDIDA' }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const draft = await service.createResponse(
      created.id,
      {
        subject: 'Respuesta a su solicitud',
        bodyText: 'Damos respuesta a su solicitud radicada.',
        recipients: ['ciudadano@example.com'],
      },
      coordinator,
      {},
    );

    expect(draft.status).toBe('DRAFT');
    expect(audit.events.at(-1)?.action).toBe('RESPONSE_DRAFT_CREATED');

    // Un borrador aún no habilita la transición.
    await expect(
      service.transition(created.id, { toStatus: 'RESPONDIDA' }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const sent = await service.sendResponse(created.id, draft.id, coordinator, {});
    expect(sent.status).toBe('SENT');
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to).toEqual(['ciudadano@example.com']);
    expect(mailer.sent[0]?.messageId).toMatch(/^<[^@]+@discol\.test>$/);
    expect(audit.events.at(-1)?.action).toBe('RESPONSE_SENT');

    // ADR-026: enviar cierra el caso solo (autoCloseOnSend por defecto);
    // repetir la transición manual ya no aplica.
    expect(repository.cases.get(created.id)?.status).toBe('CERRADA');
    expect(audit.events.at(-1)?.after).toMatchObject({ autoTransitionedTo: 'CERRADA' });
    await expect(
      service.transition(created.id, { toStatus: 'RESPONDIDA' }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('only moves to RESPONDIDA on send when auto-close is disabled (ADR-026)', async () => {
    const { service, repository } = makeService();
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    repository.settings.set('classification_params', {
      ...structuredClone(DEFAULT_CLASSIFICATION_PARAMS),
      autoCloseOnSend: false,
      autoAssignEnabled: false,
    });
    const created = await createSampleCase(service);
    await service.assign(created.id, { assigneeId: ASSIGNEE_ID }, coordinator, {});
    await service.transition(created.id, { toStatus: 'EN_GESTION' }, coordinator, {});

    const draft = await service.createResponse(
      created.id,
      {
        subject: 'Respuesta sin cierre automático',
        bodyText: 'Texto.',
        recipients: ['ciudadano@example.com'],
      },
      coordinator,
      {},
    );
    await service.sendResponse(created.id, draft.id, coordinator, {});

    expect(repository.cases.get(created.id)?.status).toBe('RESPONDIDA');
  });

  it('sends thread attachments selected at draft creation (outgoing attachments)', async () => {
    const { service, repository, mailer, files } = makeService();
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    repository.settings.set('classification_params', {
      ...structuredClone(DEFAULT_CLASSIFICATION_PARAMS),
      autoCloseOnSend: false,
      autoAssignEnabled: false,
    });
    const created = await createSampleCase(service);
    const emailId = '11111111-1111-4111-8111-111111111111';
    const attachmentId = '22222222-2222-4222-8222-222222222222';
    repository.storedFiles.set(`${created.id}|${emailId}|${attachmentId}`, {
      filename: 'soporte.pdf',
      contentType: 'application/pdf',
      storageKey: 'blobs/ab/test-blob',
    });
    files.files.set('blobs/ab/test-blob', Buffer.from('pdf-bytes'));

    const draft = await service.createResponse(
      created.id,
      {
        subject: 'Respuesta con soporte',
        bodyText: 'Adjunto el soporte solicitado.',
        recipients: ['ciudadano@example.com'],
        attachments: [{ emailId, attachmentId }],
      },
      coordinator,
      {},
    );

    expect(draft.attachments).toEqual([
      { emailId, attachmentId, filename: 'soporte.pdf', contentType: 'application/pdf' },
    ]);

    await service.sendResponse(created.id, draft.id, coordinator, {});
    expect(mailer.sent[0]?.attachments).toEqual([
      {
        filename: 'soporte.pdf',
        contentType: 'application/pdf',
        content: Buffer.from('pdf-bytes'),
      },
    ]);

    await expect(
      service.createResponse(
        created.id,
        {
          subject: 'Adjunto inexistente',
          bodyText: 'Texto.',
          recipients: ['ciudadano@example.com'],
          attachments: [
            {
              emailId: '99999999-9999-4999-8999-999999999999',
              attachmentId: '99999999-9999-4999-8999-999999999999',
            },
          ],
        },
        coordinator,
        {},
      ),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('stores new uploads as content-addressed blobs and sends them (ADR-024)', async () => {
    const { service, repository, mailer, files } = makeService();
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    repository.settings.set('classification_params', {
      ...structuredClone(DEFAULT_CLASSIFICATION_PARAMS),
      autoCloseOnSend: false,
      autoAssignEnabled: false,
    });
    const created = await createSampleCase(service);

    const upload = await service.storeResponseUpload({
      filename: 'carpeta/soporte final.pdf',
      contentType: 'application/pdf',
      content: Buffer.from('nuevo-soporte'),
    });
    expect(upload.filename).toBe('soporte final.pdf');
    expect(upload.storageKey).toMatch(/^blobs\/[0-9a-f]{2}\/[0-9a-f]{64}$/);
    expect(files.files.get(upload.storageKey)?.toString()).toBe('nuevo-soporte');

    // Mismo contenido = misma clave (deduplicado).
    const again = await service.storeResponseUpload({
      filename: 'otro nombre.pdf',
      contentType: 'application/pdf',
      content: Buffer.from('nuevo-soporte'),
    });
    expect(again.storageKey).toBe(upload.storageKey);

    const draft = await service.createResponse(
      created.id,
      {
        subject: 'Respuesta con archivo nuevo',
        bodyText: 'Adjunto el soporte nuevo.',
        recipients: ['ciudadano@example.com'],
        attachments: [
          {
            storageKey: upload.storageKey,
            filename: upload.filename,
            contentType: upload.contentType,
          },
        ],
      },
      coordinator,
      {},
    );
    expect(draft.attachments[0]).toMatchObject({
      emailId: null,
      attachmentId: null,
      storageKey: upload.storageKey,
      filename: 'soporte final.pdf',
    });

    await service.sendResponse(created.id, draft.id, coordinator, {});
    expect(mailer.sent[0]?.attachments?.[0]?.content.toString()).toBe('nuevo-soporte');

    // Claves fuera de blobs/ se rechazan (no leer archivos arbitrarios).
    await expect(
      service.createResponse(
        created.id,
        {
          subject: 'Traversal',
          bodyText: 'Texto.',
          recipients: ['ciudadano@example.com'],
          attachments: [
            {
              storageKey: '../../secret.txt',
              filename: 'secret.txt',
              contentType: 'text/plain',
            },
          ],
        },
        coordinator,
        {},
      ),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('marks the response as FAILED and allows retrying after a delivery error', async () => {
    const { service, repository, mailer } = makeService();
    const created = await createSampleCase(service);
    const draft = await service.createResponse(
      created.id,
      {
        subject: 'Respuesta a su solicitud',
        bodyText: 'Contenido de la respuesta.',
        recipients: ['ciudadano@example.com'],
      },
      coordinator,
      {},
    );

    mailer.shouldFail = true;
    await expect(service.sendResponse(created.id, draft.id, coordinator, {})).rejects.toMatchObject(
      { code: 'MAIL_DELIVERY_FAILED', status: 502 },
    );
    expect(repository.responses[0]?.status).toBe('FAILED');
    expect(repository.responses[0]?.failureReason).toContain('ECONNREFUSED');

    mailer.shouldFail = false;
    const retried = await service.sendResponse(created.id, draft.id, coordinator, {});
    expect(retried.status).toBe('SENT');
    expect(retried.failureReason).toBeNull();
  });

  it('rejects sending when SMTP is not configured', async () => {
    const { service, repository } = makeService(new FakeMailer(false));
    const created = await createSampleCase(service);
    const draft = await service.createResponse(
      created.id,
      {
        subject: 'Respuesta a su solicitud',
        bodyText: 'Contenido de la respuesta.',
        recipients: ['ciudadano@example.com'],
      },
      coordinator,
      {},
    );

    await expect(service.sendResponse(created.id, draft.id, coordinator, {})).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    expect(repository.responses[0]?.status).toBe('DRAFT');
  });

  it('creates a draft from a response template rendering case variables (RF-19)', async () => {
    const { service, repository, audit } = makeService();
    const created = await createSampleCase(service);
    const template = makeTemplate();
    repository.templates.set(template.id, template);
    repository.templates.set(
      '77777777-7777-4777-8777-777777777777',
      makeTemplate({
        id: '77777777-7777-4777-8777-777777777777',
        name: 'Genérica',
        clientId: null,
        clientName: null,
        clientCode: null,
        pqrTypeId: null,
        pqrTypeName: null,
        pqrTypeCode: null,
      }),
    );
    repository.templates.set(
      '88888888-8888-4888-8888-888888888888',
      makeTemplate({
        id: '88888888-8888-4888-8888-888888888888',
        name: 'De otro cliente',
        clientId: '99999999-9999-4999-8999-999999999999',
      }),
    );
    repository.templates.set(
      '00000000-0000-4000-8000-000000000001',
      makeTemplate({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Inactiva',
        active: false,
      }),
    );

    const applicable = await service.listResponseTemplatesForCase(created.id);
    expect(applicable.map((item) => item.name)).toEqual(['Respuesta a petición', 'Genérica']);

    const draft = await service.createResponse(
      created.id,
      { templateId: template.id, recipients: ['ciudadano@example.com'] },
      coordinator,
      {},
    );

    expect(draft.subject).toBe(`Respuesta a su solicitud ${created.radicado}`);
    expect(draft.bodyText).toBe(
      'Hola María Pérez, respondemos su Petición radicada el 2026-01-02 con vencimiento 2026-01-23.',
    );
    const event = audit.events.at(-1);
    expect(event?.action).toBe('RESPONSE_DRAFT_CREATED');
    expect(event?.after).toMatchObject({
      templateId: template.id,
      templateName: 'Respuesta a petición',
    });

    await expect(
      service.listResponseTemplatesForCase('00000000-0000-4000-8000-000000000099'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('rejects inactive, foreign or missing response templates', async () => {
    const { service, repository } = makeService();
    const created = await createSampleCase(service);

    const inactive = makeTemplate({ id: '66666666-6666-4666-8666-666666666667', active: false });
    repository.templates.set(inactive.id, inactive);
    await expect(
      service.createResponse(
        created.id,
        { templateId: inactive.id, recipients: ['ciudadano@example.com'] },
        coordinator,
        {},
      ),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    const foreign = makeTemplate({
      id: '66666666-6666-4666-8666-666666666668',
      clientId: '99999999-9999-4999-8999-999999999999',
    });
    repository.templates.set(foreign.id, foreign);
    await expect(
      service.createResponse(
        created.id,
        { templateId: foreign.id, recipients: ['ciudadano@example.com'] },
        coordinator,
        {},
      ),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    await expect(
      service.createResponse(
        created.id,
        {
          templateId: '00000000-0000-4000-8000-000000000099',
          recipients: ['ciudadano@example.com'],
        },
        coordinator,
        {},
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('classifies a pending case with radicado and deadlines', async () => {
    const { service, repository, audit } = makeService();
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    repository.settings.set('classification_params', {
      ...structuredClone(DEFAULT_CLASSIFICATION_PARAMS),
      autoAssignEnabled: false,
    });
    const pending = await createSampleCase(service);
    const stored = repository.cases.get(pending.id);
    if (stored) {
      stored.classificationStatus = 'PENDING';
      stored.radicado = null;
      stored.clientId = null;
      stored.pqrTypeId = null;
      stored.deadlineAt = null;
      stored.internalGoalAt = null;
    }

    const classified = await service.classify(
      pending.id,
      { clientId: CLIENT_ID, pqrTypeId: TYPE_ID },
      coordinator,
      {},
    );

    expect(classified.classificationStatus).toBe('CLASSIFIED');
    expect(classified.radicado).toBe('ACU-2026-000002');
    expect(classified.deadlineAt).toBe('2026-01-23T15:00:00.000Z');
    expect(audit.events.at(-1)?.action).toBe('CASE_CLASSIFIED');

    await expect(
      service.classify(pending.id, { clientId: CLIENT_ID, pqrTypeId: TYPE_ID }, coordinator, {}),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('classifies automatically with system actor and AUTO origin (RF-07)', async () => {
    const { service, repository, audit } = makeService();
    // Aislar de la asignación automática (activa por defecto desde ADR-026).
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    repository.settings.set('classification_params', {
      ...structuredClone(DEFAULT_CLASSIFICATION_PARAMS),
      autoAssignEnabled: false,
    });
    const pending = await createSampleCase(service);
    const stored = repository.cases.get(pending.id);
    if (stored) {
      stored.classificationStatus = 'PENDING';
      stored.radicado = null;
      stored.clientId = null;
      stored.pqrTypeId = null;
      stored.deadlineAt = null;
      stored.internalGoalAt = null;
    }

    const applied = await service.classifyAutomatically(
      pending.id,
      { clientCode: 'ACU', pqrTypeCode: 'PET', signals: ['dominio-remitente:acuacar.com'] },
      { requestId: 'ingest-worker-test' },
    );

    expect(applied).toBe(true);
    const after = repository.cases.get(pending.id);
    expect(after?.classificationStatus).toBe('CLASSIFIED');
    expect(after?.radicado).toMatch(/^ACU-2026-/);
    expect(after?.deadlineAt?.toISOString()).toBe('2026-01-23T15:00:00.000Z');

    const event = audit.events.at(-1);
    expect(event?.action).toBe('CASE_CLASSIFIED');
    expect(event?.actorUserId).toBeNull();
    expect(event?.actorRole).toBeNull();
    expect(event?.after).toMatchObject({
      classificationOrigin: 'AUTO',
      signals: ['dominio-remitente:acuacar.com'],
    });

    // Una segunda aplicación ya no aplica (el caso no está pendiente).
    await expect(
      service.classifyAutomatically(
        pending.id,
        { clientCode: 'ACU', pqrTypeCode: 'PET', signals: [] },
        {},
      ),
    ).resolves.toBe(false);

    // Códigos desconocidos: no se toca el caso.
    const other = await createSampleCase(service);
    const otherStored = repository.cases.get(other.id);
    if (otherStored) {
      otherStored.classificationStatus = 'PENDING';
      otherStored.radicado = null;
      otherStored.clientId = null;
      otherStored.pqrTypeId = null;
    }
    await expect(
      service.classifyAutomatically(
        other.id,
        { clientCode: 'XXX', pqrTypeCode: 'PET', signals: [] },
        {},
      ),
    ).resolves.toBe(false);
    expect(repository.cases.get(other.id)?.classificationStatus).toBe('PENDING');
  });

  it('auto-assigns by least open load after classifying when enabled (ADR-025)', async () => {
    const { service, repository, audit } = makeService();
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    repository.settings.set('classification_params', {
      ...structuredClone(DEFAULT_CLASSIFICATION_PARAMS),
      autoAssignEnabled: true,
    });
    // Segundo auxiliar sin casos abiertos: debe ganar la asignación.
    repository.users.set('88888888-8888-4888-8888-888888888888', {
      id: '88888888-8888-4888-8888-888888888888',
      email: 'libre@discol.test',
      fullName: 'Auxiliar Libre',
      role: 'AUXILIAR',
    });
    // El auxiliar base ya tiene un caso abierto (carga 1); el libre tiene 0.
    const busy = await createSampleCase(service);
    const busyStored = repository.cases.get(busy.id);
    if (busyStored) {
      busyStored.assigneeId = ASSIGNEE_ID;
      busyStored.status = 'EN_GESTION';
    }

    const pending = await createSampleCase(service);
    const stored = repository.cases.get(pending.id);
    if (stored) {
      stored.classificationStatus = 'PENDING';
      stored.radicado = null;
      stored.clientId = null;
      stored.pqrTypeId = null;
      stored.deadlineAt = null;
      stored.internalGoalAt = null;
      stored.assigneeId = null;
      stored.status = 'RADICADA';
    }

    const classified = await service.classify(
      pending.id,
      { clientId: CLIENT_ID, pqrTypeId: TYPE_ID },
      coordinator,
      {},
    );

    expect(classified.assigneeId).toBe('88888888-8888-4888-8888-888888888888');
    expect(classified.status).toBe('ASIGNADA');
    const assignEvent = audit.events.find((event) => event.action === 'CASE_ASSIGNED');
    expect(assignEvent?.after).toMatchObject({ assignmentOrigin: 'AUTO' });
  });

  it('tracks per-user unread state: detail marks read, list reflects it (ADR-032)', async () => {
    const { service } = makeService();
    const created = await createSampleCase(service);

    const before = await service.list({ page: 1, pageSize: 20 }, ACTOR_ID);
    expect(before.items[0]?.isUnread).toBe(true);

    const unreadOnly = await service.list({ page: 1, pageSize: 20, unread: true }, ACTOR_ID);
    expect(unreadOnly.items.map((item) => item.id)).toContain(created.id);

    const detail = await service.detail(created.id, ACTOR_ID);
    expect(detail.isUnread).toBe(false);

    const after = await service.list({ page: 1, pageSize: 20 }, ACTOR_ID);
    expect(after.items[0]?.isUnread).toBe(false);

    const unreadAfterRead = await service.list({ page: 1, pageSize: 20, unread: true }, ACTOR_ID);
    expect(unreadAfterRead.items.map((item) => item.id)).not.toContain(created.id);

    // Otro usuario sigue viéndolo como no leído.
    const otherViewer = await service.list({ page: 1, pageSize: 20 }, ASSIGNEE_ID);
    expect(otherViewer.items[0]?.isUnread).toBe(true);
  });

  it('summarizes the thread and flags reply emails newer than the last read (ADR-038)', async () => {
    const now = new Date('2026-01-04T12:00:00.000Z');
    const clock: Clock = { now: () => now };
    const { service, repository } = makeService(new FakeMailer(), clock);
    const created = await createSampleCase(service);

    const inboundEmail = (
      id: string,
      receivedAt: string,
      subject = 'Re: Solicitud de información sobre mi factura',
    ): CaseEmailRecord => ({
      id,
      direction: 'INBOUND',
      fromEmail: 'ciudadano@example.com',
      fromName: 'María Pérez',
      to: ['pqr@discol.test'],
      cc: [],
      subject,
      bodyText: 'Contenido del correo',
      hasHtml: false,
      messageId: `<${id}@example.com>`,
      inReplyTo: null,
      sentAt: new Date(receivedAt),
      receivedAt: new Date(receivedAt),
      createdAt: new Date(receivedAt),
      attachmentCount: 0,
      attachments: [],
    });

    repository.emailsByCase.set(created.id, [
      inboundEmail('email-1', '2026-01-02T14:00:00.000Z', 'Solicitud inicial'),
      inboundEmail('email-2', '2026-01-03T09:00:00.000Z'),
      inboundEmail('email-3', '2026-01-03T11:00:00.000Z'),
    ]);

    await service.createResponse(
      created.id,
      {
        subject: 'Re: Solicitud de información sobre mi factura',
        bodyText: 'Respuesta de la plataforma',
        recipients: ['ciudadano@example.com'],
      },
      coordinator,
      {},
    );
    const draft = repository.responses[0];
    if (!draft) throw new Error('Borrador de prueba no creado');
    await repository.markResponseSent({
      responseId: draft.id,
      caseId: created.id,
      actorUserId: ACTOR_ID,
      actorRole: 'COORDINADOR',
      providerMessageId: '<respuesta-1@discol.test>',
      at: new Date('2026-01-03T10:00:00.000Z'),
      context: {},
    });

    // Lectura previa del coordinador: anterior a los correos 2 y 3.
    await repository.markCaseRead(ACTOR_ID, created.id, new Date('2026-01-02T16:00:00.000Z'));

    const listed = await service.list({ page: 1, pageSize: 20 }, ACTOR_ID);
    const listedCase = listed.items.find((item) => item.id === created.id);
    expect(listedCase?.isUnread).toBe(false);
    expect(listedCase?.thread).toEqual({
      emailCount: 3,
      sentResponseCount: 1,
      messageCount: 4,
      lastMessageAt: '2026-01-03T11:00:00.000Z',
      lastMessageDirection: 'INBOUND',
      newEmailCount: 2,
    });

    // Filtro «correo nuevo»: solo aplica a quien ya había abierto el caso.
    const withNew = await service.list({ page: 1, pageSize: 20, newEmails: true }, ACTOR_ID);
    expect(withNew.items.map((item) => item.id)).toContain(created.id);
    const otherWithNew = await service.list(
      { page: 1, pageSize: 20, newEmails: true },
      ASSIGNEE_ID,
    );
    expect(otherWithNew.items.map((item) => item.id)).not.toContain(created.id);
    const otherCase = await service.list({ page: 1, pageSize: 20 }, ASSIGNEE_ID);
    expect(otherCase.items.find((item) => item.id === created.id)?.thread?.newEmailCount).toBe(0);

    // El detalle marca como nuevos los correos posteriores a la lectura previa.
    const detail = await service.detail(created.id, ACTOR_ID);
    expect(detail.emails.find((email) => email.id === 'email-1')?.isNew).toBeUndefined();
    expect(detail.emails.find((email) => email.id === 'email-2')?.isNew).toBe(true);
    expect(detail.emails.find((email) => email.id === 'email-3')?.isNew).toBe(true);
    expect(detail.thread).toMatchObject({ messageCount: 4, newEmailCount: 2 });

    // Tras abrir el detalle (lectura = ahora), los correos dejan de ser nuevos.
    const afterRead = await service.list({ page: 1, pageSize: 20, newEmails: true }, ACTOR_ID);
    expect(afterRead.items.map((item) => item.id)).not.toContain(created.id);
    const afterListed = await service.list({ page: 1, pageSize: 20 }, ACTOR_ID);
    expect(afterListed.items.find((item) => item.id === created.id)?.thread?.newEmailCount).toBe(0);
    const detailAgain = await service.detail(created.id, ACTOR_ID);
    expect(detailAgain.emails.some((email) => email.isNew)).toBe(false);
    expect(detailAgain.thread?.newEmailCount).toBe(0);
  });

  it('orders cases by last thread activity and returns an empty thread for cases without mail', async () => {
    const now = new Date('2026-01-04T12:00:00.000Z');
    const clock: Clock = { now: () => now };
    const { service, repository } = makeService(new FakeMailer(), clock);

    const older = await service.create(
      {
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        subject: 'Caso con respuesta reciente en el hilo',
        senderEmail: 'ciudadano@example.com',
        receivedAt: '2026-01-02T10:00:00.000Z',
      },
      coordinator,
      { requestId: 'req-older' },
    );
    const newer = await service.create(
      {
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        subject: 'Caso reciente sin correos en el hilo',
        senderEmail: 'ciudadano@example.com',
        receivedAt: '2026-01-03T10:00:00.000Z',
      },
      coordinator,
      { requestId: 'req-newer' },
    );

    repository.emailsByCase.set(older.id, [
      {
        id: 'email-reply',
        direction: 'INBOUND',
        fromEmail: 'ciudadano@example.com',
        fromName: 'María Pérez',
        to: ['pqr@discol.test'],
        cc: [],
        subject: 'Re: Caso con respuesta reciente en el hilo',
        bodyText: 'Respuesta del ciudadano',
        hasHtml: false,
        messageId: '<reply@example.com>',
        inReplyTo: '<root@example.com>',
        sentAt: new Date('2026-01-04T09:00:00.000Z'),
        receivedAt: new Date('2026-01-04T09:00:00.000Z'),
        createdAt: new Date('2026-01-04T09:00:00.000Z'),
        attachmentCount: 0,
        attachments: [],
      },
    ]);

    const byRecent = await service.list({ page: 1, pageSize: 20 }, ACTOR_ID);
    expect(byRecent.items[0]?.id).toBe(newer.id);

    const byActivity = await service.list({ page: 1, pageSize: 20, sort: 'activity' }, ACTOR_ID);
    expect(byActivity.items[0]?.id).toBe(older.id);
    expect(byActivity.items[0]?.thread).toMatchObject({
      emailCount: 1,
      sentResponseCount: 0,
      messageCount: 1,
      lastMessageDirection: 'INBOUND',
      lastMessageAt: '2026-01-04T09:00:00.000Z',
    });
    expect(byActivity.items[1]?.thread).toMatchObject({
      emailCount: 0,
      sentResponseCount: 0,
      messageCount: 0,
      lastMessageAt: null,
      lastMessageDirection: null,
      newEmailCount: 0,
    });
  });

  it('exposes a classification suggestion in the case detail', async () => {
    const { service, repository } = makeService();
    const created = await createSampleCase(service);
    const stored = repository.cases.get(created.id);
    if (stored) {
      stored.senderEmail = 'formularios@acuacar.com';
      stored.mailFields = {
        poliza: '720562',
        documento: null,
        nombre: null,
        correo: null,
        direccion: null,
        telefono: null,
        descripcion: null,
      };
    }

    const detail = await service.detail(created.id);

    expect(detail.classificationSuggestion.clientCode).toBe('ACU');
    expect(detail.classificationSuggestion.signals).toContain('dominio-remitente:acuacar.com');
  });

  it('imports a migrated spreadsheet row preserving its radicado (RF-32)', async () => {
    const { service, repository, audit } = makeService();

    const imported = await service.importMigratedCase(
      {
        rowNumber: 2,
        status: 'CERRADA',
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        assigneeId: null,
        radicado: 'HIST-2025-0042',
        subject: 'Caso histórico de ejemplo',
        senderEmail: 'ciudadano@example.com',
        senderName: 'Ciudadano Ejemplo',
        receivedAt: new Date('2025-06-02T15:00:00.000Z'),
        description: 'Descripción que venía en la hoja.',
      },
      { id: ACTOR_ID, role: 'ADMINISTRADOR' },
      { requestId: 'import-test' },
    );

    expect(imported.radicado).toBe('HIST-2025-0042');
    expect(imported.classificationStatus).toBe('CLASSIFIED');
    expect(imported.status).toBe('CERRADA');
    expect(imported.deadlineAt).not.toBeNull();
    expect(imported.origin).toBe('MIGRATED');

    const stored = repository.cases.get(imported.id);
    expect(stored?.origin).toBe('MIGRATED');
    expect(stored?.closedAt?.toISOString()).toBe('2025-06-02T15:00:00.000Z');
    expect(repository.notes.at(-1)?.body).toBe('Descripción que venía en la hoja.');
    expect(audit.events.at(-1)?.action).toBe('CASE_MIGRATED_IMPORTED');

    // Mismo radicado: conflicto de duplicado.
    await expect(
      service.importMigratedCase(
        {
          rowNumber: 3,
          status: 'RADICADA',
          clientId: CLIENT_ID,
          pqrTypeId: TYPE_ID,
          assigneeId: null,
          radicado: 'HIST-2025-0042',
          subject: 'Duplicado',
          senderEmail: 'otro@example.com',
          senderName: null,
          receivedAt: new Date('2025-06-03T15:00:00.000Z'),
          description: null,
        },
        { id: ACTOR_ID, role: 'ADMINISTRADOR' },
        {},
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('imports unclassified rows as pending without radicado or deadlines', async () => {
    const { service, repository } = makeService();

    const imported = await service.importMigratedCase(
      {
        rowNumber: 5,
        status: 'RADICADA',
        clientId: null,
        pqrTypeId: null,
        assigneeId: null,
        radicado: null,
        subject: 'Fila sin clasificar',
        senderEmail: 'sin-datos@example.com',
        senderName: null,
        receivedAt: new Date('2025-07-01T15:00:00.000Z'),
        description: null,
      },
      { id: ACTOR_ID, role: 'ADMINISTRADOR' },
      {},
    );

    expect(imported.classificationStatus).toBe('PENDING');
    expect(imported.radicado).toBeNull();
    expect(imported.deadlineAt).toBeNull();
    expect(repository.cases.get(imported.id)?.origin).toBe('MIGRATED');
  });

  it('updates classification params validated against catalogs and previews (RF-07)', async () => {
    const { service, repository, audit } = makeService();
    // Catálogo completo de la prueba (la siembra base solo trae ACU/PET).
    repository.clients.set('22222222-2222-4222-8222-222222222222', {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Surtigas',
      code: 'SUR',
      radicadoFormat: '{prefix}-{year}-{seq:6}',
      active: true,
    });
    for (const [id, code, name] of [
      ['33333333-3333-4333-8333-333333333333', 'QUE', 'Queja'],
      ['44444444-4444-4444-8444-444444444444', 'REC', 'Reclamo'],
      ['55555555-5555-4555-8555-555555555555', 'SUG', 'Sugerencia'],
      ['66666666-6666-4666-8666-666666666666', 'DEN', 'Denuncia'],
    ] as const) {
      repository.types.set(id, { id, code, name, description: null, active: true });
    }
    const { DEFAULT_CLASSIFICATION_PARAMS } = await import('@pqr/shared');
    const custom = structuredClone(DEFAULT_CLASSIFICATION_PARAMS);
    custom.clientMinScore = 5;
    custom.types = custom.types.map((type) =>
      type.code === 'QUE' ? { ...type, strong: [...type.strong, 'reiterado'] } : type,
    );

    const saved = await service.updateClassificationParams(custom, coordinator, {
      requestId: 'params-1',
    });

    expect(saved.clientMinScore).toBe(5);
    expect(repository.settings.get('classification_params')).toMatchObject({
      clientMinScore: 5,
    });
    expect(audit.events.at(-1)?.action).toBe('CLASSIFICATION_PARAMS_UPDATED');
    expect(audit.events.at(-1)?.before).toMatchObject({ clientMinScore: 4 });

    const loaded = await service.getClassificationParams();
    expect(loaded.clientMinScore).toBe(5);

    const preview = service.previewClassification(custom, {
      subject: 'Consulta reiterada',
      bodyText: 'Escribo de nuevo, es reiterado lo de mi factura.',
      fromEmail: 'formularios@acuacar.com',
      hasPolicyForm: false,
    });
    expect(preview.pqrTypeCode).toBe('QUE');

    // Código inexistente en el catálogo: se rechaza sin guardar.
    const broken = structuredClone(custom);
    broken.brands = [{ code: 'XXX', brand: 'inexistente', domains: ['inexistente.com'] }];
    await expect(service.updateClassificationParams(broken, coordinator, {})).rejects.toMatchObject(
      { status: 404 },
    );
    expect(repository.settings.get('classification_params')).toMatchObject({
      clientMinScore: 5,
    });
  });

  it('filters the inbox by type, assignee, origin and received range', async () => {
    const { service, repository } = makeService();
    const first = await createSampleCase(service);
    const second = await service.importMigratedCase(
      {
        rowNumber: 9,
        status: 'RADICADA',
        clientId: CLIENT_ID,
        pqrTypeId: TYPE_ID,
        assigneeId: ASSIGNEE_ID,
        radicado: 'HIST-2025-0009',
        subject: 'Caso migrado para filtro',
        senderEmail: 'migrado@example.com',
        senderName: null,
        receivedAt: new Date('2025-06-02T15:00:00.000Z'),
        description: null,
      },
      { id: ACTOR_ID, role: 'ADMINISTRADOR' },
      {},
    );
    const firstStored = repository.cases.get(first.id);
    if (firstStored) firstStored.assigneeId = ASSIGNEE_ID;

    const byOrigin = await service.list({
      page: 1,
      pageSize: 20,
      origin: 'MIGRATED',
    });
    expect(byOrigin.items.map((item) => item.id)).toEqual([second.id]);

    const byAssigneeAndType = await service.list({
      page: 1,
      pageSize: 20,
      assigneeId: ASSIGNEE_ID,
      pqrTypeId: TYPE_ID,
    });
    expect(byAssigneeAndType.total).toBe(2);

    const byRange = await service.list({
      page: 1,
      pageSize: 20,
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(byRange.items.map((item) => item.id)).toEqual([first.id]);

    // Orden por defecto: más recientes primero; deadline/oldest invierten.
    const recentDefault = await service.list({ page: 1, pageSize: 20 });
    expect(recentDefault.items.map((item) => item.id)).toEqual([first.id, second.id]);

    const byDeadline = await service.list({ page: 1, pageSize: 20, sort: 'deadline' });
    expect(byDeadline.items.map((item) => item.id)).toEqual([second.id, first.id]);

    const oldest = await service.list({ page: 1, pageSize: 20, sort: 'oldest' });
    expect(oldest.items.map((item) => item.id)).toEqual([second.id, first.id]);
  });

  it('generates alerts once per threshold (deduplicated)', async () => {
    const { service, repository } = makeService();
    const created = await createSampleCase(service);
    const stored = repository.cases.get(created.id);
    if (stored) {
      stored.status = 'EN_GESTION';
      stored.assigneeId = ASSIGNEE_ID;
      stored.receivedAt = new Date('2025-12-29T15:00:00.000Z');
      stored.internalGoalAt = new Date('2025-12-31T15:00:00.000Z');
      stored.deadlineAt = new Date('2026-01-19T15:00:00.000Z');
    }

    const first = await service.generateAlerts(coordinator, {});
    expect(first.scanned).toBe(1);
    expect(first.created).toBe(1);

    const second = await service.generateAlerts(coordinator, {});
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(1);
  });

  it('does not audit scheduled alert runs that create nothing (ADR-031)', async () => {
    const { service, repository, audit } = makeService();
    const created = await createSampleCase(service);
    const stored = repository.cases.get(created.id);
    if (stored) {
      stored.status = 'EN_GESTION';
      stored.assigneeId = ASSIGNEE_ID;
      stored.receivedAt = new Date('2025-12-29T15:00:00.000Z');
      stored.internalGoalAt = new Date('2025-12-31T15:00:00.000Z');
      stored.deadlineAt = new Date('2026-01-19T15:00:00.000Z');
    }

    const systemActor = { id: null, role: null } as const;
    const first = await service.generateAlerts(systemActor, {});
    expect(first.created).toBe(1);
    const afterFirst = audit.events.filter((e) => e.action === 'ALERTS_GENERATED').length;
    expect(afterFirst).toBe(1);

    const second = await service.generateAlerts(systemActor, {});
    expect(second.created).toBe(0);
    expect(audit.events.filter((e) => e.action === 'ALERTS_GENERATED').length).toBe(1);

    // La ejecución manual sí audita aunque no cree alertas.
    await service.generateAlerts(coordinator, {});
    expect(audit.events.filter((e) => e.action === 'ALERTS_GENERATED').length).toBe(2);
  });

  it('downloads an attachment only when it belongs to the case email', async () => {
    const { service, repository, files } = makeService();
    const created = await createSampleCase(service);
    const emailId = 'email-1';
    const attachmentId = 'att-1';
    repository.storedFiles.set(`${created.id}|${emailId}|${attachmentId}`, {
      filename: 'factura.pdf',
      contentType: 'application/pdf',
      storageKey: 'key-1',
    });
    files.files.set('key-1', Buffer.from('pdf-bytes'));

    const download = await service.downloadAttachment(created.id, emailId, attachmentId);
    expect(download.filename).toBe('factura.pdf');
    expect(download.content.toString()).toBe('pdf-bytes');

    await expect(
      service.downloadAttachment(created.id, emailId, 'otra-cosa'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('loads an email HTML body from storage on demand', async () => {
    const { service, repository, files } = makeService();
    const created = await createSampleCase(service);
    const emailId = 'email-1';
    repository.emailHtmlPaths.set(`${created.id}|${emailId}`, 'key-html');
    files.files.set('key-html', Buffer.from('<p>Hola</p>', 'utf8'));

    await expect(service.emailHtml(created.id, emailId)).resolves.toEqual({ html: '<p>Hola</p>' });
    await expect(service.emailHtml(created.id, 'otro')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    repository.emailHtmlPaths.set(`${created.id}|email-sin-html`, '');
    await expect(service.emailHtml(created.id, 'email-sin-html')).resolves.toEqual({
      html: null,
    });
  });

  it('formats radicados with the configured template', () => {
    expect(formatRadicado('{prefix}-{year}-{seq:6}', 'SUR', 2026, 42)).toBe('SUR-2026-000042');
    expect(formatRadicado('{prefix}/{seq:4}', 'ACU', 2026, 7)).toBe('ACU/0007');
  });
});
