import { randomUUID } from 'node:crypto';
import {
  addBusinessDays,
  canTransition,
  subtractBusinessDays,
  CASE_STATUS_LABELS,
  computeCaseRisk,
  isClosedStatus,
  classificationParamsSchema,
  DEFAULT_CLASSIFICATION_PARAMS,
  missingMailFieldKeys,
  renderResponseTemplateText,
  toDateKey,
  type AddCaseNoteInput,
  type AlertRunDto,
  type AssignCaseInput,
  type AssignableUserDto,
  type AuthUser,
  type CaseDetailDto,
  type CaseDto,
  type CaseEmailDto,
  type CaseNoteDto,
  type CaseResponseDto,
  type CaseRisk,
  type CaseStatus,
  type CaseThreadSummaryDto,
  type ClassificationParams,
  type ClassifyCaseInput,
  type ClientDto,
  type CreateCaseInput,
  type CreateCaseResponseInput,
  type CreateClientInput,
  type CreatePqrTypeInput,
  type HolidaySet,
  type ListCasesQuery,
  type PqrTypeDto,
  type ResponseTemplateDto,
  type ResponseTemplateVariables,
  type Role,
  type TransitionCaseInput,
} from '@pqr/shared';
import type { Clock } from '../../infra/clock.js';
import { isDuplicateEntryError } from '../../infra/db/errors.js';
import {
  AppError,
  conflict,
  forbidden,
  notFound,
  validationError,
} from '../../infra/http/errors.js';
import type { Mailer } from '../../infra/mail/mailer.js';
import type { AttachmentStorage } from '../mail-ingest/mail-ingest.types.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import { blobStorageKey } from '../mail-ingest/mail-assets.js';
import { sha256Hex } from '../mail-ingest/mail-parser.js';
import { suggestClassification } from './case-classifier.js';
import type {
  AssignableUserRecord,
  CaseEmailRecord,
  CaseRecord,
  CaseRepository,
  CaseResponseRecord,
  CaseThreadStatsRecord,
  ResponseAttachmentRef,
  ResponseTemplateRecord,
} from './case.types.js';

/** Actor de una clasificación: usuario autenticado o sistema (automática). */
export interface ClassificationActor {
  id: string | null;
  role: Role | null;
}

/** Fila normalizada de la hoja histórica (RF-32) lista para importar. */
export interface ImportMigratedCaseInput {
  rowNumber: number;
  status: CaseStatus;
  clientId: string | null;
  pqrTypeId: string | null;
  assigneeId: string | null;
  radicado: string | null;
  subject: string;
  senderEmail: string;
  senderName: string | null;
  receivedAt: Date;
  description: string | null;
}

/**
 * Plazo provisional cuando no hay regla SLA para cliente/tipo.
 * Pendiente de la tabla oficial de Discol/Jurídico (decisión 1, revisión ERS).
 */
const DEFAULT_BUSINESS_DAYS = 15;
const DEFAULT_INTERNAL_GOAL_DAYS = 2;

export interface CaseServiceDeps {
  cases: CaseRepository;
  audit: AuditWriter;
  clock: Clock;
  mailer: Mailer;
  files: AttachmentStorage;
}

function maxDate(dates: Array<Date | null | undefined>): Date | null {
  let max: Date | null = null;
  for (const date of dates) {
    if (date && (max === null || date.getTime() > max.getTime())) max = date;
  }
  return max;
}

/** Resumen del hilo a partir de las estadísticas agregadas del repositorio. */
function toThreadSummary(stats: CaseThreadStatsRecord | undefined): CaseThreadSummaryDto {
  const emailCount = stats?.inboundCount ?? 0;
  const sentResponseCount = stats?.sentResponseCount ?? 0;
  const lastInbound = stats?.lastInboundAt ?? null;
  const lastSent = stats?.lastSentResponseAt ?? null;
  let lastMessageAt: Date | null = null;
  let lastMessageDirection: 'INBOUND' | 'OUTBOUND' | null = null;
  if (lastInbound && (!lastSent || lastInbound.getTime() >= lastSent.getTime())) {
    lastMessageAt = lastInbound;
    lastMessageDirection = 'INBOUND';
  } else if (lastSent) {
    lastMessageAt = lastSent;
    lastMessageDirection = 'OUTBOUND';
  }
  return {
    emailCount,
    sentResponseCount,
    messageCount: emailCount + sentResponseCount,
    lastMessageAt: lastMessageAt?.toISOString() ?? null,
    lastMessageDirection,
    newEmailCount: stats?.newEmailCount ?? 0,
  };
}

function toEmailDto(email: CaseEmailRecord, isNew = false): CaseEmailDto {
  return {
    id: email.id,
    direction: email.direction,
    fromEmail: email.fromEmail,
    fromName: email.fromName,
    to: email.to,
    cc: email.cc,
    subject: email.subject,
    bodyText: email.bodyText,
    hasHtml: email.hasHtml,
    messageId: email.messageId,
    inReplyTo: email.inReplyTo,
    sentAt: email.sentAt?.toISOString() ?? null,
    receivedAt: email.receivedAt?.toISOString() ?? null,
    attachmentCount: email.attachmentCount,
    attachments: email.attachments,
    ...(isNew ? { isNew: true } : {}),
  };
}

function toResponseDto(response: CaseResponseRecord): CaseResponseDto {
  return {
    id: response.id,
    authorId: response.authorId,
    authorName: response.authorName,
    status: response.status,
    subject: response.subject,
    bodyText: response.bodyText,
    recipients: response.recipients,
    cc: response.cc,
    attachments: response.attachments,
    sentAt: response.sentAt?.toISOString() ?? null,
    providerMessageId: response.providerMessageId,
    failureReason: response.failureReason,
    createdAt: response.createdAt.toISOString(),
  };
}

function toCaseDto(
  record: CaseRecord,
  risk: CaseRisk | null = null,
  isUnread?: boolean,
  thread?: CaseThreadSummaryDto,
): CaseDto {
  return {
    id: record.id,
    ...(isUnread === undefined ? {} : { isUnread }),
    ...(thread ? { thread } : {}),
    radicado: record.radicado,
    clientId: record.clientId,
    clientName: record.clientName,
    pqrTypeId: record.pqrTypeId,
    pqrTypeName: record.pqrTypeName,
    status: record.status,
    classificationStatus: record.classificationStatus,
    origin: record.origin,
    assigneeId: record.assigneeId,
    assigneeName: record.assigneeName,
    assigneeEmail: record.assigneeEmail,
    subject: record.subject,
    senderEmail: record.senderEmail,
    senderName: record.senderName,
    receivedAt: record.receivedAt.toISOString(),
    deadlineAt: record.deadlineAt?.toISOString() ?? null,
    internalGoalAt: record.internalGoalAt?.toISOString() ?? null,
    closedAt: record.closedAt?.toISOString() ?? null,
    reopenedAt: record.reopenedAt?.toISOString() ?? null,
    risk,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function formatRadicado(format: string, code: string, year: number, seq: number): string {
  const withSeq = format.replace(/\{seq:(\d+)\}/, (_match, digits: string) =>
    String(seq).padStart(Number(digits), '0'),
  );
  const replaced = withSeq
    .replace('{prefix}', code)
    .replace('{year}', String(year))
    .replace('{seq}', String(seq));

  // Si el formato configurado no incluye secuencia, se agrega al final.
  return replaced === format && !format.includes('{seq')
    ? `${replaced}-${String(seq).padStart(6, '0')}`
    : replaced;
}

export class CaseService {
  private readonly cases: CaseRepository;
  private readonly audit: AuditWriter;
  private readonly clock: Clock;
  private readonly mailer: Mailer;
  private readonly files: AttachmentStorage;

  constructor(deps: CaseServiceDeps) {
    this.cases = deps.cases;
    this.audit = deps.audit;
    this.clock = deps.clock;
    this.mailer = deps.mailer;
    this.files = deps.files;
  }

  private async holidaysForYears(years: number[]): Promise<HolidaySet> {
    if (years.length === 0) return new Set();
    const from = Math.min(...years);
    const to = Math.max(...years);
    return new Set(await this.cases.listHolidayKeys(from, to));
  }

  private riskFor(record: CaseRecord, holidays: HolidaySet): CaseRisk | null {
    return computeCaseRisk({
      status: record.status,
      receivedAt: record.receivedAt,
      internalGoalAt: record.internalGoalAt,
      deadlineAt: record.deadlineAt,
      now: this.clock.now(),
      holidays,
    });
  }

  /** Plazos y radicado provisional para un caso (radicación o clasificación). */
  private async computeTerms(
    client: ClientDto,
    pqrType: PqrTypeDto,
    receivedAt: Date,
  ): Promise<{ radicado: string; deadlineAt: Date; internalGoalAt: Date }> {
    const year = receivedAt.getUTCFullYear();
    const holidays = new Set(await this.cases.listHolidayKeys(year, year + 1));

    const sla = await this.cases.findSlaRule(client.id, pqrType.id, toDateKey(receivedAt));
    const businessDays = sla?.businessDays ?? DEFAULT_BUSINESS_DAYS;
    const internalGoalDays =
      sla?.internalGoalDays ??
      (await this.cases.getSettingNumber('internal_goal_days')) ??
      DEFAULT_INTERNAL_GOAL_DAYS;

    // RN-02/RF-10: la meta interna es la fecha límite legal menos N días.
    // Se restan días hábiles de forma provisional (pendiente confirmar con
    // Discol/Jurídico si los N días son hábiles o calendario).
    const deadlineAt = addBusinessDays(receivedAt, businessDays, holidays);
    const internalGoalAt = subtractBusinessDays(deadlineAt, internalGoalDays, holidays);

    const seq = await this.cases.nextRadicado(client.id, year);
    return {
      radicado: formatRadicado(client.radicadoFormat, client.code, year, seq),
      deadlineAt,
      internalGoalAt,
    };
  }

  async list(
    query: ListCasesQuery,
    viewerUserId?: string,
  ): Promise<{ items: CaseDto[]; total: number }> {
    const result = await this.cases.list({
      page: query.page,
      pageSize: query.pageSize,
      ...(query.search ? { search: query.search } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.pqrTypeId ? { pqrTypeId: query.pqrTypeId } : {}),
      ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}),
      ...(query.classificationStatus ? { classificationStatus: query.classificationStatus } : {}),
      ...(query.risk ? { risk: query.risk } : {}),
      ...(query.origin ? { origin: query.origin } : {}),
      sort: query.sort ?? 'recent',
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
      ...(query.unassigned ? { unassigned: true } : {}),
      ...(query.unread && viewerUserId ? { unreadOnly: true, unreadByUserId: viewerUserId } : {}),
      ...(query.newEmails && viewerUserId
        ? { newEmailsOnly: true, newEmailsByUserId: viewerUserId }
        : {}),
    });

    const caseIds = result.items.map((item) => item.id);
    const [readIdsList, statsList] = await Promise.all([
      viewerUserId ? this.cases.listReadCaseIds(viewerUserId, caseIds) : Promise.resolve([]),
      this.cases.threadStats(caseIds, viewerUserId),
    ]);
    const readIds = new Set(readIdsList);
    const statsByCase = new Map(statsList.map((stats) => [stats.caseId, stats]));

    const holidays = await this.holidaysForYears(
      result.items.flatMap((record) => [
        record.receivedAt.getUTCFullYear(),
        (record.internalGoalAt ?? record.receivedAt).getUTCFullYear(),
        (record.deadlineAt ?? record.receivedAt).getUTCFullYear(),
      ]),
    );
    return {
      items: result.items.map((record) =>
        toCaseDto(
          record,
          this.riskFor(record, holidays),
          viewerUserId ? !readIds.has(record.id) : undefined,
          toThreadSummary(statsByCase.get(record.id)),
        ),
      ),
      total: result.total,
    };
  }

  async detail(id: string, viewerUserId?: string): Promise<CaseDetailDto> {
    const record = await this.cases.findById(id);
    if (!record) {
      throw notFound('Caso no encontrado');
    }

    // Abrir el detalle marca el caso como leído para este usuario (ADR-032).
    // El `read_at` previo se captura antes para marcar los correos nuevos del
    // hilo que llegaron desde la última visita (ADR-038).
    let previousReadAt: Date | null = null;
    if (viewerUserId) {
      try {
        previousReadAt = await this.cases.getCaseReadAt(viewerUserId, record.id);
      } catch {
        previousReadAt = null;
      }
      try {
        await this.cases.markCaseRead(viewerUserId, record.id, this.clock.now());
      } catch {
        // La lectura no debe impedir ver el caso.
      }
    }

    const [events, notes, assignments, responses, emails] = await Promise.all([
      this.cases.listEvents(id),
      this.cases.listNotes(id),
      this.cases.listAssignments(id),
      this.cases.listResponses(id),
      this.cases.listEmails(id),
    ]);
    const holidays = await this.holidaysForYears([
      record.receivedAt.getUTCFullYear(),
      (record.internalGoalAt ?? record.receivedAt).getUTCFullYear(),
      (record.deadlineAt ?? record.receivedAt).getUTCFullYear(),
    ]);

    const firstInboundEmail = [...emails]
      .filter((email) => email.direction === 'INBOUND')
      .sort(
        (a, b) =>
          (a.receivedAt ?? a.sentAt ?? a.createdAt ?? new Date(0)).getTime() -
          (b.receivedAt ?? b.sentAt ?? b.createdAt ?? new Date(0)).getTime(),
      )[0];
    const classificationParams = await this.getClassificationParams();
    const classificationSuggestion = suggestClassification(
      {
        subject: firstInboundEmail?.subject ?? record.subject,
        bodyText: firstInboundEmail?.bodyText ?? null,
        html: null,
        fromEmail: firstInboundEmail?.fromEmail ?? record.senderEmail,
        mailboxEmail: null,
        mailFields: record.mailFields,
      },
      classificationParams,
    );

    const inboundEmails = emails.filter((email) => email.direction === 'INBOUND');
    const sentResponses = responses.filter((response) => response.status === 'SENT');
    const isEmailNew = (email: CaseEmailRecord): boolean => {
      if (!previousReadAt || email.direction !== 'INBOUND') return false;
      const effectiveAt = email.receivedAt ?? email.sentAt ?? email.createdAt;
      return effectiveAt ? effectiveAt.getTime() > previousReadAt.getTime() : false;
    };
    const emailDtos = emails.map((email) => toEmailDto(email, isEmailNew(email)));
    const thread = toThreadSummary({
      caseId: record.id,
      inboundCount: inboundEmails.length,
      sentResponseCount: sentResponses.length,
      lastInboundAt: maxDate(
        inboundEmails.map((email) => email.receivedAt ?? email.sentAt ?? email.createdAt ?? null),
      ),
      lastSentResponseAt: maxDate(
        sentResponses.map((response) => response.sentAt ?? response.createdAt),
      ),
      newEmailCount: emailDtos.filter((email) => email.isNew).length,
    });

    return {
      ...toCaseDto(
        record,
        this.riskFor(record, holidays),
        viewerUserId ? false : undefined,
        thread,
      ),
      classificationSuggestion,
      mailFields: record.mailFields
        ? { ...record.mailFields, missingFields: missingMailFieldKeys(record.mailFields) }
        : null,
      events: events.map((event) => ({
        id: event.id,
        eventType: event.eventType,
        actorUserId: event.actorUserId,
        actorRole: event.actorRole,
        occurredAt: event.occurredAt.toISOString(),
        before: event.before ?? null,
        after: event.after ?? null,
        metadata: event.metadata ?? null,
      })),
      notes: notes.map((note) => ({
        id: note.id,
        authorId: note.authorId,
        authorName: note.authorName,
        body: note.body,
        createdAt: note.createdAt.toISOString(),
      })),
      assignments: assignments.map((assignment) => ({
        id: assignment.id,
        assigneeId: assignment.assigneeId,
        assigneeName: assignment.assigneeName,
        assignedById: assignment.assignedById,
        reason: assignment.reason,
        assignedAt: assignment.assignedAt.toISOString(),
        unassignedAt: assignment.unassignedAt?.toISOString() ?? null,
      })),
      responses: responses.map(toResponseDto),
      emails: emailDtos,
    };
  }

  async downloadAttachment(
    caseId: string,
    emailId: string,
    attachmentId: string,
  ): Promise<{ filename: string; contentType: string; content: Buffer }> {
    const file = await this.cases.findAttachment(caseId, emailId, attachmentId);
    if (!file) {
      throw notFound('Adjunto no encontrado');
    }
    return {
      filename: file.filename,
      contentType: file.contentType,
      content: await this.files.read(file.storageKey),
    };
  }

  async downloadRawEmail(
    caseId: string,
    emailId: string,
  ): Promise<{ filename: string; contentType: string; content: Buffer }> {
    const file = await this.cases.findRawEmail(caseId, emailId);
    if (!file) {
      throw notFound('Correo original no encontrado');
    }
    return {
      filename: file.filename,
      contentType: file.contentType,
      content: await this.files.read(file.storageKey),
    };
  }

  async emailHtml(caseId: string, emailId: string): Promise<{ html: string | null }> {
    const email = await this.cases.findEmailHtmlPath(caseId, emailId);
    if (!email) {
      throw notFound('Correo no encontrado');
    }
    if (!email.storageKey) {
      return { html: null };
    }
    try {
      const content = await this.files.read(email.storageKey);
      return { html: content.toString('utf8') };
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
        throw notFound('Contenido HTML del correo no disponible');
      }
      throw error;
    }
  }

  async create(input: CreateCaseInput, actor: AuthUser, context: AuditContext): Promise<CaseDto> {
    const client = await this.cases.findClientById(input.clientId);
    if (!client || !client.active) {
      throw notFound('Cliente no encontrado o inactivo');
    }

    const pqrType = await this.cases.findPqrTypeById(input.pqrTypeId);
    if (!pqrType || !pqrType.active) {
      throw notFound('Tipo de PQR no encontrado o inactivo');
    }

    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : this.clock.now();
    const { radicado, deadlineAt, internalGoalAt } = await this.computeTerms(
      client,
      pqrType,
      receivedAt,
    );

    let created: CaseRecord;
    try {
      created = await this.cases.create({
        id: randomUUID(),
        radicado,
        clientId: client.id,
        pqrTypeId: pqrType.id,
        subject: input.subject,
        senderEmail: input.senderEmail,
        senderName: input.senderName ?? null,
        receivedAt,
        deadlineAt,
        internalGoalAt,
        actorUserId: actor.id,
        actorRole: actor.role,
        context,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('El radicado generado ya existe; inténtalo de nuevo');
      }
      throw error;
    }

    if (input.description) {
      await this.cases.addNote(created.id, actor.id, input.description);
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CASE_CREATED',
      entityType: 'case',
      entityId: created.id,
      after: {
        radicado: created.radicado,
        status: created.status,
        clientId: created.clientId,
        pqrTypeId: created.pqrTypeId,
        deadlineAt: created.deadlineAt?.toISOString() ?? null,
        internalGoalAt: created.internalGoalAt?.toISOString() ?? null,
      },
      ...context,
    });

    return toCaseDto(created);
  }

  async assign(
    id: string,
    input: AssignCaseInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<CaseDto> {
    const current = await this.cases.findById(id);
    if (!current) {
      throw notFound('Caso no encontrado');
    }

    if (isClosedStatus(current.status)) {
      throw conflict('Un caso cerrado no puede asignarse; reábrelo primero');
    }

    const assignee = await this.cases.findActiveUser(input.assigneeId);
    if (!assignee) {
      throw notFound('Usuario asignado no encontrado o inactivo');
    }

    const updated = await this.doAssign(
      current,
      assignee,
      actor,
      input.reason ?? null,
      'MANUAL',
      context,
    );

    return toCaseDto(updated);
  }

  private async doAssign(
    current: CaseRecord,
    assignee: AssignableUserRecord,
    actor: ClassificationActor,
    reason: string | null,
    origin: 'MANUAL' | 'AUTO',
    context: AuditContext,
  ): Promise<CaseRecord> {
    const nextStatus = current.status === 'RADICADA' ? 'ASIGNADA' : current.status;
    const updated = await this.cases.assign({
      caseId: current.id,
      assigneeId: assignee.id,
      assignedById: actor.id,
      actorRole: actor.role,
      reason,
      nextStatus,
      previousAssigneeId: current.assigneeId,
      at: this.clock.now(),
      context,
    });

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CASE_ASSIGNED',
      entityType: 'case',
      entityId: updated.id,
      before: { assigneeId: current.assigneeId, status: current.status },
      after: {
        assigneeId: assignee.id,
        status: updated.status,
        assignmentOrigin: origin,
      },
      ...context,
    });

    return updated;
  }

  /**
   * Asignación automática por menor carga tras clasificar (ADR-025), solo si
   * el parámetro está activo y el caso no tiene responsable. Nunca rompe la
   * clasificación: cualquier fallo deja el caso asignable manualmente.
   */
  private async maybeAutoAssign(
    record: CaseRecord,
    actor: ClassificationActor,
    context: AuditContext,
  ): Promise<CaseRecord> {
    if (record.assigneeId || isClosedStatus(record.status)) return record;

    try {
      const params = await this.getClassificationParams();
      if (!params.autoAssignEnabled) return record;

      const candidates = await this.cases.listAssignableUsers();
      if (candidates.length === 0) return record;

      const openCases = await this.cases.listOpenCases();
      const loadByUser = new Map<string, number>();
      for (const open of openCases) {
        if (open.assigneeId) {
          loadByUser.set(open.assigneeId, (loadByUser.get(open.assigneeId) ?? 0) + 1);
        }
      }

      let best = candidates[0]!;
      for (const candidate of candidates) {
        if ((loadByUser.get(candidate.id) ?? 0) < (loadByUser.get(best.id) ?? 0)) {
          best = candidate;
        }
      }

      return await this.doAssign(
        record,
        best,
        actor,
        'Asignación automática por menor carga',
        'AUTO',
        context,
      );
    } catch {
      return record;
    }
  }

  async transition(
    id: string,
    input: TransitionCaseInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<CaseDto> {
    const current = await this.cases.findById(id);
    if (!current) {
      throw notFound('Caso no encontrado');
    }

    if (!canTransition(current.status, input.toStatus)) {
      throw conflict(
        `No es posible pasar de ${CASE_STATUS_LABELS[current.status]} a ${CASE_STATUS_LABELS[input.toStatus]}`,
      );
    }

    if (input.toStatus === 'REABIERTA' && !actor.permissions.includes('cases:reopen')) {
      throw forbidden('No tienes permiso para reabrir casos');
    }

    if (input.toStatus === 'REABIERTA' && (!input.note || input.note.trim().length < 3)) {
      throw validationError('Ingresa el motivo de la reapertura (mínimo 3 caracteres)');
    }

    if (input.toStatus === 'RESPONDIDA') {
      const sentResponses = await this.cases.countSentResponses(current.id);
      if (sentResponses === 0) {
        throw conflict('Registra una respuesta antes de pasar el caso a Respondida');
      }
    }

    const at = this.clock.now();
    const updated = await this.cases.transition({
      caseId: current.id,
      toStatus: input.toStatus,
      actorUserId: actor.id,
      actorRole: actor.role,
      note: input.note ?? null,
      ...(input.toStatus === 'CERRADA' ? { closedAt: at } : {}),
      ...(input.toStatus === 'REABIERTA' ? { reopenedAt: at } : {}),
      at,
      context,
    });

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CASE_TRANSITIONED',
      entityType: 'case',
      entityId: updated.id,
      before: { status: current.status },
      after: { status: updated.status },
      ...context,
    });

    return toCaseDto(updated);
  }

  async addNote(
    id: string,
    input: AddCaseNoteInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<CaseNoteDto> {
    const current = await this.cases.findById(id);
    if (!current) {
      throw notFound('Caso no encontrado');
    }

    if (current.status === 'CERRADA') {
      throw conflict('Reabre el caso antes de agregar notas');
    }

    const note = await this.cases.addNote(current.id, actor.id, input.body, {
      actorRole: actor.role,
      at: this.clock.now(),
      context,
    });

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CASE_NOTE_ADDED',
      entityType: 'case',
      entityId: current.id,
      after: { noteId: note.id },
      ...context,
    });

    return {
      id: note.id,
      authorId: note.authorId,
      authorName: note.authorName,
      body: note.body,
      createdAt: note.createdAt.toISOString(),
    };
  }

  /** Variables de plantilla (RF-19) con los datos actuales del caso. */
  private templateVariables(current: CaseRecord): ResponseTemplateVariables {
    return {
      radicado: current.radicado ?? '',
      nombre: current.senderName ?? current.senderEmail,
      correo: current.senderEmail,
      cliente: current.clientName ?? '',
      tipo: current.pqrTypeName ?? '',
      asunto: current.subject,
      fecha: current.receivedAt.toISOString().slice(0, 10),
      fechaLimite: current.deadlineAt?.toISOString().slice(0, 10) ?? '',
      poliza: current.mailFields?.poliza ?? '',
      documento: current.mailFields?.documento ?? '',
      telefono: current.mailFields?.telefono ?? '',
      direccion: current.mailFields?.direccion ?? '',
    };
  }

  private toTemplateDto(record: ResponseTemplateRecord): ResponseTemplateDto {
    return {
      id: record.id,
      clientId: record.clientId,
      clientName: record.clientName,
      clientCode: record.clientCode,
      pqrTypeId: record.pqrTypeId,
      pqrTypeName: record.pqrTypeName,
      pqrTypeCode: record.pqrTypeCode,
      name: record.name,
      subject: record.subject,
      body: record.body,
      active: record.active,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  /** Plantillas activas que aplican al cliente/tipo del caso (RF-19). */
  async listResponseTemplatesForCase(id: string): Promise<ResponseTemplateDto[]> {
    const current = await this.cases.findById(id);
    if (!current) {
      throw notFound('Caso no encontrado');
    }
    const templates = await this.cases.listActiveResponseTemplatesForCase(
      current.clientId,
      current.pqrTypeId,
    );
    return templates.map((template) => this.toTemplateDto(template));
  }

  /**
   * Guarda un archivo nuevo para adjuntar a una respuesta (ADR-024): se
   * almacena como blob por SHA-256 (deduplicado, mismo esquema que los
   * adjuntos entrantes) y se devuelve su referencia para el borrador.
   */
  async storeResponseUpload(file: {
    filename: string;
    contentType: string | undefined;
    content: Buffer;
  }): Promise<{
    storageKey: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
  }> {
    if (file.content.length === 0) {
      throw validationError('El archivo está vacío');
    }
    const filename =
      file.filename
        .replace(/^.*[/\\]/, '')
        .trim()
        .slice(0, 255) || 'adjunto';
    const contentType = file.contentType?.trim() || 'application/octet-stream';
    const storageKey = blobStorageKey(sha256Hex(file.content));
    await this.files.save(storageKey, file.content);
    return { storageKey, filename, contentType, sizeBytes: file.content.length };
  }

  /** Guarda una respuesta como borrador; el envío real va en sendResponse. */
  async createResponse(
    id: string,
    input: CreateCaseResponseInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<CaseResponseDto> {
    const current = await this.cases.findById(id);
    if (!current) {
      throw notFound('Caso no encontrado');
    }

    if (current.status === 'CERRADA') {
      throw conflict('Reabre el caso antes de registrar una respuesta');
    }

    // Con plantilla (RF-19) el servidor genera asunto y cuerpo desde ella;
    // sin plantilla se usa el texto enviado (el esquema exige bodyText).
    let subject = input.subject ?? `Re: ${current.subject}`;
    let bodyText = input.bodyText ?? '';
    let usedTemplate: ResponseTemplateRecord | null = null;

    if (input.templateId) {
      const template = await this.cases.findResponseTemplateById(input.templateId);
      if (!template) {
        throw notFound('Plantilla de respuesta no encontrada');
      }
      if (!template.active) {
        throw conflict('La plantilla está inactiva; elige otra o reactívala');
      }
      const applies =
        (template.clientId === null || template.clientId === current.clientId) &&
        (template.pqrTypeId === null || template.pqrTypeId === current.pqrTypeId);
      if (!applies) {
        throw conflict(
          'La plantilla no aplica al cliente y tipo de este caso; clasifica el caso o elige otra plantilla',
        );
      }

      const variables = this.templateVariables(current);
      subject = renderResponseTemplateText(template.subject, variables).trim();
      bodyText = renderResponseTemplateText(template.body, variables).trim();
      usedTemplate = template;
    }

    // Adjuntos salientes: archivos del hilo del caso o subidos nuevos (blobs).
    const attachments: ResponseAttachmentRef[] = [];
    for (const ref of input.attachments ?? []) {
      if ('storageKey' in ref) {
        if (!ref.storageKey.startsWith('blobs/')) {
          throw validationError('Referencia de adjunto inválida');
        }
        attachments.push({
          emailId: null,
          attachmentId: null,
          storageKey: ref.storageKey,
          filename: ref.filename,
          contentType: ref.contentType,
        });
        continue;
      }
      const file = await this.cases.findAttachment(current.id, ref.emailId, ref.attachmentId);
      if (!file) {
        throw validationError('Uno de los adjuntos seleccionados no existe en este caso');
      }
      attachments.push({
        emailId: ref.emailId,
        attachmentId: ref.attachmentId,
        filename: file.filename,
        contentType: file.contentType,
      });
    }

    const responseId = randomUUID();
    await this.cases.createResponseDraft({
      id: responseId,
      caseId: current.id,
      authorId: actor.id,
      actorRole: actor.role,
      subject,
      bodyText,
      recipients: input.recipients,
      cc: input.cc ?? [],
      attachments,
      at: this.clock.now(),
      context,
    });

    const saved = (await this.cases.listResponses(current.id)).find(
      (response) => response.id === responseId,
    );
    if (!saved) {
      throw new AppError('INTERNAL_ERROR', 500, 'No se pudo recuperar la respuesta creada');
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'RESPONSE_DRAFT_CREATED',
      entityType: 'case',
      entityId: current.id,
      after: {
        responseId: saved.id,
        subject: saved.subject,
        ...(usedTemplate ? { templateId: usedTemplate.id, templateName: usedTemplate.name } : {}),
      },
      ...context,
    });

    return toResponseDto(saved);
  }

  /**
   * Envía por SMTP una respuesta en borrador (o fallida, para reintentar),
   * encadenada al hilo del caso. Éxito: SENT + último Message-ID del caso.
   * Fallo de entrega: FAILED con motivo y error 502 MAIL_DELIVERY_FAILED.
   */
  async sendResponse(
    caseId: string,
    responseId: string,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<CaseResponseDto> {
    const current = await this.cases.findById(caseId);
    if (!current) {
      throw notFound('Caso no encontrado');
    }

    const response = (await this.cases.listResponses(current.id)).find(
      (candidate) => candidate.id === responseId,
    );
    if (!response) {
      throw notFound('Respuesta no encontrada');
    }

    if (response.status === 'SENT') {
      throw conflict('La respuesta ya fue enviada');
    }

    if (!this.mailer.configured) {
      throw conflict(
        'SMTP no configurado: define SMTP_HOST y SMTP_FROM en el entorno para enviar respuestas',
      );
    }

    const thread = await this.cases.getThreadHeaders(current.id);
    const references = [...new Set([thread.threadRootMessageId, thread.lastMessageId])].filter(
      (value): value is string => Boolean(value),
    );
    const providerMessageId = `<${randomUUID()}@${this.mailer.messageIdDomain}>`;

    try {
      const mailAttachments: Array<{ filename: string; contentType: string; content: Buffer }> = [];
      for (const ref of response.attachments) {
        if (ref.storageKey) {
          mailAttachments.push({
            filename: ref.filename,
            contentType: ref.contentType,
            content: await this.files.read(ref.storageKey),
          });
          continue;
        }
        if (!ref.emailId || !ref.attachmentId) {
          throw new Error(`Adjunto no disponible: ${ref.filename}`);
        }
        const file = await this.cases.findAttachment(current.id, ref.emailId, ref.attachmentId);
        if (!file) {
          throw new Error(`Adjunto no disponible: ${ref.filename}`);
        }
        mailAttachments.push({
          filename: ref.filename,
          contentType: ref.contentType,
          content: await this.files.read(file.storageKey),
        });
      }

      await this.mailer.send({
        messageId: providerMessageId,
        to: response.recipients,
        cc: response.cc,
        subject: response.subject,
        text: response.bodyText ?? '',
        ...(mailAttachments.length > 0 ? { attachments: mailAttachments } : {}),
        ...(thread.lastMessageId ? { inReplyTo: thread.lastMessageId } : {}),
        ...(references.length > 0 ? { references } : {}),
      });
    } catch (error) {
      const reason = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
      await this.cases.markResponseFailed({
        responseId: response.id,
        caseId: current.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        reason,
        at: this.clock.now(),
        context,
      });
      await this.audit.record({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'RESPONSE_SEND_FAILED',
        entityType: 'case',
        entityId: current.id,
        after: { responseId: response.id, reason },
        ...context,
      });
      throw new AppError('MAIL_DELIVERY_FAILED', 502, `No se pudo enviar la respuesta: ${reason}`);
    }

    const at = this.clock.now();
    await this.cases.markResponseSent({
      responseId: response.id,
      caseId: current.id,
      actorUserId: actor.id,
      actorRole: actor.role,
      providerMessageId,
      at,
      context,
    });

    // Automatización (ADR-025/026): al enviar con éxito el caso avanza solo.
    // Con autoCloseOnSend va directo a CERRADA (RF-22); si no, a RESPONDIDA.
    const classificationParams = await this.getClassificationParams();
    let autoTransitionedTo: string | undefined;
    if (classificationParams.autoCloseOnSend) {
      const closed = await this.autoTransitionTo(
        current,
        'CERRADA',
        'Cierre automático al enviar la respuesta (RF-22)',
        actor,
        at,
        context,
      );
      if (closed) autoTransitionedTo = 'CERRADA';
    }
    if (!autoTransitionedTo) {
      const responded = await this.autoTransitionTo(
        current,
        'RESPONDIDA',
        'Paso automático a Respondida al enviar la respuesta (RF-22)',
        actor,
        at,
        context,
      );
      if (responded) autoTransitionedTo = 'RESPONDIDA';
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'RESPONSE_SENT',
      entityType: 'case',
      entityId: current.id,
      after: {
        responseId: response.id,
        providerMessageId,
        ...(autoTransitionedTo ? { autoTransitionedTo } : {}),
      },
      ...context,
    });

    const saved = (await this.cases.listResponses(current.id)).find(
      (candidate) => candidate.id === response.id,
    );
    return toResponseDto(saved ?? { ...response, status: 'SENT', sentAt: at, failureReason: null });
  }

  /** Clasifica un caso pendiente (origen correo): asigna cliente/tipo, radicado y plazos. */
  async classify(
    id: string,
    input: ClassifyCaseInput,
    actor: ClassificationActor,
    context: AuditContext,
  ): Promise<CaseDto> {
    const current = await this.cases.findById(id);
    if (!current) {
      throw notFound('Caso no encontrado');
    }

    if (current.classificationStatus !== 'PENDING') {
      throw conflict('El caso ya está clasificado');
    }

    const client = await this.cases.findClientById(input.clientId);
    if (!client || !client.active) {
      throw notFound('Cliente no encontrado o inactivo');
    }

    const pqrType = await this.cases.findPqrTypeById(input.pqrTypeId);
    if (!pqrType || !pqrType.active) {
      throw notFound('Tipo de PQR no encontrado o inactivo');
    }

    return this.classifyRecord(current, client, pqrType, actor, 'MANUAL', [], context);
  }

  /**
   * Clasificación automática (RF-07): aplica una sugerencia completa
   * (cliente + tipo) al caso recién ingerido. Devuelve false sin tocar nada
   * si el caso ya no está pendiente o si el cliente/tipo no existe o está
   * inactivo; el caso queda para clasificación manual.
   */
  async classifyAutomatically(
    caseId: string,
    suggestion: { clientCode: string; pqrTypeCode: string; signals: string[] },
    context: AuditContext,
  ): Promise<boolean> {
    const current = await this.cases.findById(caseId);
    if (!current || current.classificationStatus !== 'PENDING') {
      return false;
    }

    const client = await this.cases.findClientByCode(suggestion.clientCode);
    if (!client?.active) {
      return false;
    }

    const pqrType = await this.cases.findPqrTypeByCode(suggestion.pqrTypeCode);
    if (!pqrType?.active) {
      return false;
    }

    await this.classifyRecord(
      current,
      client,
      pqrType,
      { id: null, role: null },
      'AUTO',
      suggestion.signals,
      context,
    );
    return true;
  }

  /** Parámetros vigentes de clasificación automática (settings o defectos). */
  async getClassificationParams(): Promise<ClassificationParams> {
    const stored = await this.cases.getSettingJson('classification_params');
    if (stored === null) return DEFAULT_CLASSIFICATION_PARAMS;
    const parsed = classificationParamsSchema.safeParse(stored);
    return parsed.success ? parsed.data : DEFAULT_CLASSIFICATION_PARAMS;
  }

  /** Guarda los parámetros validados y audita antes/después (ADR-019). */
  async updateClassificationParams(
    params: ClassificationParams,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ClassificationParams> {
    for (const brand of params.brands) {
      const client = await this.cases.findClientByCode(brand.code);
      if (!client) {
        throw notFound(`Cliente no encontrado para el código ${brand.code}`);
      }
    }
    for (const type of params.types) {
      const pqrType = await this.cases.findPqrTypeByCode(type.code);
      if (!pqrType) {
        throw notFound(`Tipo de PQR no encontrado para el código ${type.code}`);
      }
    }

    const before = await this.getClassificationParams();
    await this.cases.setSettingJson('classification_params', params, actor.id);

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CLASSIFICATION_PARAMS_UPDATED',
      entityType: 'classification_params',
      entityId: 'classification_params',
      before,
      after: params,
      ...context,
    });

    return params;
  }

  /** Vista previa asistida: sugiere con unos parámetros sin guardarlos. */
  previewClassification(
    params: ClassificationParams,
    sample: { subject: string; bodyText: string; fromEmail: string; hasPolicyForm: boolean },
  ): { clientCode: string | null; pqrTypeCode: string | null; signals: string[] } {
    return suggestClassification(
      {
        subject: sample.subject,
        bodyText: sample.bodyText,
        html: null,
        fromEmail: sample.fromEmail,
        mailboxEmail: null,
        mailFields: sample.hasPolicyForm
          ? {
              poliza: 'preview',
              documento: null,
              nombre: null,
              correo: null,
              direccion: null,
              telefono: null,
              descripcion: null,
            }
          : null,
      },
      params,
    );
  }

  /**
   * Transición automática tras un envío exitoso. Subir a RESPONDIDA respeta
   * la máquina de estados; llegar a CERRADA es la excepción del sistema (el
   * envío es el hecho que justifica el cierre desde cualquier estado abierto)
   * y genera un único evento. Nunca rompe el envío ya registrado.
   */
  private async autoTransitionTo(
    current: CaseRecord,
    toStatus: CaseStatus,
    note: string,
    actor: ClassificationActor,
    at: Date,
    context: AuditContext,
  ): Promise<boolean> {
    if (current.status === toStatus || current.status === 'CERRADA') return false;
    if (toStatus !== 'CERRADA' && !canTransition(current.status, toStatus)) return false;

    try {
      await this.cases.transition({
        caseId: current.id,
        toStatus,
        actorUserId: actor.id,
        actorRole: actor.role,
        note,
        ...(toStatus === 'CERRADA' ? { closedAt: at } : {}),
        at,
        context,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async classifyRecord(
    current: CaseRecord,
    client: ClientDto,
    pqrType: PqrTypeDto,
    actor: ClassificationActor,
    origin: 'MANUAL' | 'AUTO',
    signals: string[],
    context: AuditContext,
  ): Promise<CaseDto> {
    const { radicado, deadlineAt, internalGoalAt } = await this.computeTerms(
      client,
      pqrType,
      current.receivedAt,
    );

    let updated: CaseRecord;
    try {
      updated = await this.cases.classify({
        caseId: current.id,
        clientId: client.id,
        pqrTypeId: pqrType.id,
        radicado,
        deadlineAt,
        internalGoalAt,
        actorUserId: actor.id,
        actorRole: actor.role,
        classificationOrigin: origin,
        signals,
        at: this.clock.now(),
        context,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('El radicado generado ya existe; inténtalo de nuevo');
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CASE_CLASSIFIED',
      entityType: 'case',
      entityId: updated.id,
      before: { classificationStatus: current.classificationStatus },
      after: {
        clientId: client.id,
        pqrTypeId: pqrType.id,
        radicado: updated.radicado,
        classificationStatus: updated.classificationStatus,
        classificationOrigin: origin,
        ...(signals.length > 0 ? { signals } : {}),
      },
      ...context,
    });

    const assigned = await this.maybeAutoAssign(updated, actor, context);
    return toCaseDto(assigned, null);
  }

  /**
   * Importa una fila del histórico de la hoja de cálculo (RF-32) como caso
   * `MIGRATED`. Si trae cliente y tipo se clasifica calculando plazos con las
   * reglas vigentes a la fecha de recepción; el radicado de la hoja se
   * conserva si viene y no existe ya. Sin cliente/tipo queda pendiente con
   * radicado solo si venía en la fila. El actor debe ser un usuario real
   * (las notas/eventos lo referencian).
   */
  async importMigratedCase(
    input: ImportMigratedCaseInput,
    actor: { id: string; role: Role },
    context: AuditContext,
  ): Promise<CaseDto> {
    if (input.radicado) {
      const existing = await this.cases.findByRadicado(input.radicado);
      if (existing) {
        throw conflict(
          `Ya existe un caso con el radicado ${input.radicado} (fila ${input.rowNumber})`,
        );
      }
    }

    let client: ClientDto | null = null;
    let pqrType: PqrTypeDto | null = null;
    if (input.clientId) {
      client = await this.cases.findClientById(input.clientId);
      if (!client) {
        throw notFound(`Cliente no encontrado para la fila ${input.rowNumber}`);
      }
    }
    if (input.pqrTypeId) {
      pqrType = await this.cases.findPqrTypeById(input.pqrTypeId);
      if (!pqrType) {
        throw notFound(`Tipo de PQR no encontrado para la fila ${input.rowNumber}`);
      }
    }

    const classified = Boolean(client && pqrType);
    let radicado = input.radicado;
    let deadlineAt: Date | null = null;
    let internalGoalAt: Date | null = null;

    if (classified && client && pqrType) {
      const terms = await this.computeTerms(client, pqrType, input.receivedAt);
      deadlineAt = terms.deadlineAt;
      internalGoalAt = terms.internalGoalAt;
      radicado = radicado ?? terms.radicado;
    }

    let created: CaseRecord;
    try {
      created = await this.cases.createMigratedCase({
        id: randomUUID(),
        rowNumber: input.rowNumber,
        status: input.status,
        clientId: client?.id ?? null,
        pqrTypeId: pqrType?.id ?? null,
        assigneeId: input.assigneeId,
        radicado,
        classificationStatus: classified ? 'CLASSIFIED' : 'PENDING',
        subject: input.subject,
        senderEmail: input.senderEmail,
        senderName: input.senderName,
        receivedAt: input.receivedAt,
        deadlineAt,
        internalGoalAt,
        // La hoja no trae fecha de cierre confiable: se aproxima con la
        // recepción para que un caso cerrado migrado sea coherente.
        closedAt: input.status === 'CERRADA' ? input.receivedAt : null,
        description: input.description,
        actorUserId: actor.id,
        actorRole: actor.role,
        context,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict(`Radicado duplicado al importar la fila ${input.rowNumber}`);
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CASE_MIGRATED_IMPORTED',
      entityType: 'case',
      entityId: created.id,
      after: {
        rowNumber: input.rowNumber,
        radicado: created.radicado,
        status: created.status,
        classificationStatus: created.classificationStatus,
        source: 'SPREADSHEET_IMPORT',
      },
      ...context,
    });

    return toCaseDto(created, null);
  }

  /**
   * Genera alertas (70/100/vencido) para casos abiertos con riesgo actual y
   * notificaciones internas al responsable. Deduplicado por clave única:
   * ejecutar de nuevo no crea duplicados. Pensado para correrse por
   * endpoint manual (Coordinador) o por un trabajo programado externo.
   */
  async generateAlerts(actor: ClassificationActor, context: AuditContext): Promise<AlertRunDto> {
    const openCases = await this.cases.listOpenCases();
    const years = openCases.flatMap((record) => [
      record.receivedAt.getUTCFullYear(),
      (record.internalGoalAt ?? record.receivedAt).getUTCFullYear(),
      (record.deadlineAt ?? record.receivedAt).getUTCFullYear(),
    ]);
    const holidays = await this.holidaysForYears(years);

    const thresholdByRisk: Record<CaseRisk, '70' | '100' | 'OVERDUE'> = {
      AT_RISK: '70',
      GOAL_BREACHED: '100',
      OVERDUE: 'OVERDUE',
    };

    let created = 0;
    let skipped = 0;

    for (const record of openCases) {
      const risk = this.riskFor(record, holidays);
      if (!risk) {
        skipped += 1;
        continue;
      }

      const threshold = thresholdByRisk[risk];
      const inserted = await this.cases.createAlertIfAbsent({
        id: randomUUID(),
        caseId: record.id,
        threshold,
        dedupeKey: `case:${record.id}:${threshold}`,
        notificationUserId: record.assigneeId,
        notificationTitle: `Caso ${record.radicado ?? record.id} ${risk === 'OVERDUE' ? ' vencido' : risk === 'GOAL_BREACHED' ? ' con meta interna vencida' : ' en riesgo'}`,
        notificationBody: `${record.subject} · Vence: ${record.deadlineAt?.toISOString() ?? 'sin plazo'}`,
      });

      if (inserted) created += 1;
      else skipped += 1;
    }

    // Como las corridas vacías del worker (ADR-021): la evaluación automática
    // tras cada ingesta no audita si no creó ninguna alerta. La manual sí.
    const isScheduledEmptyRun = actor.id === null && created === 0;
    if (!isScheduledEmptyRun) {
      await this.audit.record({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'ALERTS_GENERATED',
        entityType: 'case',
        after: { scanned: openCases.length, created, skipped },
        ...context,
      });
    }

    return { scanned: openCases.length, created, skipped };
  }

  async listAssignableUsers(): Promise<AssignableUserDto[]> {
    const users = await this.cases.listAssignableUsers();
    return users.map((user) => ({ ...user }));
  }

  async listClients(): Promise<ClientDto[]> {
    return this.cases.listClients();
  }

  async createClient(
    input: CreateClientInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ClientDto> {
    const existing = await this.cases.findClientByCode(input.code);
    if (existing) {
      throw conflict('Ya existe un cliente con ese código');
    }

    let created: ClientDto;
    try {
      created = await this.cases.createClient({
        id: randomUUID(),
        name: input.name,
        code: input.code,
        radicadoFormat: input.radicadoFormat ?? '{prefix}-{year}-{seq:6}',
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un cliente con ese código');
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CLIENT_CREATED',
      entityType: 'client',
      entityId: created.id,
      after: created,
      ...context,
    });

    return created;
  }

  async listPqrTypes(): Promise<PqrTypeDto[]> {
    return this.cases.listPqrTypes();
  }

  async createPqrType(
    input: CreatePqrTypeInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<PqrTypeDto> {
    const existing = await this.cases.findPqrTypeByCode(input.code);
    if (existing) {
      throw conflict('Ya existe un tipo de PQR con ese código');
    }

    let created: PqrTypeDto;
    try {
      created = await this.cases.createPqrType({
        id: randomUUID(),
        code: input.code,
        name: input.name,
        description: input.description ?? null,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un tipo de PQR con ese código');
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'PQR_TYPE_CREATED',
      entityType: 'pqr_type',
      entityId: created.id,
      after: created,
      ...context,
    });

    return created;
  }
}
