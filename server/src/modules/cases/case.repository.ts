import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  like,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Database } from '../../infra/db/client.js';
import {
  alerts,
  attachments,
  caseAssignments,
  caseEvents,
  caseReads,
  caseNotes,
  caseResponses,
  cases,
  clients,
  emailMessages,
  holidays,
  notifications,
  pqrTypes,
  radicadoSequences,
  responseTemplates,
  settings,
  slaRules,
  users,
} from '../../infra/db/schema.js';
import type {
  AddNoteEventData,
  AssignCaseData,
  AssignableUserRecord,
  CaseAssignmentRecord,
  CaseEventRecord,
  CaseNoteRecord,
  CaseEmailRecord,
  CaseRecord,
  CaseRepository,
  CaseResponseRecord,
  ClassifyCaseData,
  ClientDto,
  CreateCaseData,
  CreateAlertData,
  CreateCaseResponseData,
  CreateClientData,
  CreateMigratedCaseData,
  CreatePqrTypeData,
  ListCasesParams,
  ListCasesResult,
  CaseThreadStatsRecord,
  MarkResponseFailedData,
  MarkResponseSentData,
  PqrTypeDto,
  ResponseTemplateRecord,
  SlaRuleRecord,
  StoredMailFields,
  StoredCaseFile,
  ThreadHeaders,
  TransitionCaseData,
} from './case.types.js';

const OPEN_STATUSES = ['RADICADA', 'ASIGNADA', 'EN_GESTION', 'REABIERTA'] as const;

const assigneeUsers = alias(users, 'case_assignee');
const noteAuthors = alias(users, 'note_author');

const caseSelection = {
  id: cases.id,
  radicado: cases.radicado,
  clientId: cases.clientId,
  clientName: clients.name,
  pqrTypeId: cases.pqrTypeId,
  pqrTypeName: pqrTypes.name,
  status: cases.status,
  classificationStatus: cases.classificationStatus,
  origin: cases.origin,
  assigneeId: cases.assigneeId,
  assigneeName: assigneeUsers.fullName,
  assigneeEmail: assigneeUsers.email,
  subject: cases.subject,
  senderEmail: cases.senderEmail,
  senderName: cases.senderName,
  receivedAt: cases.receivedAt,
  deadlineAt: cases.deadlineAt,
  internalGoalAt: cases.internalGoalAt,
  closedAt: cases.closedAt,
  reopenedAt: cases.reopenedAt,
  mailFieldsJson: cases.mailFieldsJson,
  version: cases.version,
  createdAt: cases.createdAt,
  updatedAt: cases.updatedAt,
};

type CaseRow = {
  id: string;
  radicado: string | null;
  clientId: string | null;
  clientName: string | null;
  pqrTypeId: string | null;
  pqrTypeName: string | null;
  status: CaseRecord['status'];
  classificationStatus: CaseRecord['classificationStatus'];
  origin: CaseRecord['origin'];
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
  mailFieldsJson: StoredMailFields | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

function mapCase(row: CaseRow): CaseRecord {
  const { mailFieldsJson, ...rest } = row;
  return { ...rest, mailFields: mailFieldsJson ?? null };
}

function escapeLike(value: string): string {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  // Las columnas DATETIME se guardan en UTC y las expresiones SQL crudas
  // (p. ej. MAX(...)) llegan como texto sin zona: interpretarlas como UTC
  // evita que `new Date()` aplique la zona horaria local del servidor.
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Fecha efectiva de un correo entrante (coincide con el COALESCE de SQL). */
const INBOUND_EFFECTIVE_AT = sql`coalesce(${emailMessages.receivedAt}, ${emailMessages.sentAt}, ${emailMessages.createdAt})`;

/** Fecha efectiva de una respuesta enviada (coincide con el COALESCE de SQL). */
const SENT_RESPONSE_AT = sql`coalesce(${caseResponses.sentAt}, ${caseResponses.createdAt})`;

export class DrizzleCaseRepository implements CaseRepository {
  constructor(private readonly db: Database) {}

  private baseQuery() {
    return this.db
      .select(caseSelection)
      .from(cases)
      .leftJoin(clients, eq(cases.clientId, clients.id))
      .leftJoin(pqrTypes, eq(cases.pqrTypeId, pqrTypes.id))
      .leftJoin(assigneeUsers, eq(cases.assigneeId, assigneeUsers.id));
  }

  async findById(id: string): Promise<CaseRecord | null> {
    const rows = await this.baseQuery().where(eq(cases.id, id)).limit(1);
    const row = rows[0];
    return row ? mapCase(row) : null;
  }

  async list(params: ListCasesParams): Promise<ListCasesResult> {
    const filters: SQL[] = [];

    if (params.status) filters.push(eq(cases.status, params.status));
    if (params.clientId) filters.push(eq(cases.clientId, params.clientId));
    if (params.pqrTypeId) filters.push(eq(cases.pqrTypeId, params.pqrTypeId));
    if (params.assigneeId) filters.push(eq(cases.assigneeId, params.assigneeId));
    if (params.classificationStatus) {
      filters.push(eq(cases.classificationStatus, params.classificationStatus));
    }
    if (params.origin) {
      filters.push(eq(cases.origin, params.origin));
    }
    if (params.from) {
      filters.push(gte(cases.receivedAt, new Date(`${params.from}T00:00:00.000Z`)));
    }
    if (params.to) {
      const toExclusive = new Date(`${params.to}T00:00:00.000Z`);
      toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
      filters.push(lt(cases.receivedAt, toExclusive));
    }
    if (params.unassigned) {
      filters.push(isNull(cases.assigneeId), inArray(cases.status, [...OPEN_STATUSES]));
    }
    if (params.unreadOnly && params.unreadByUserId) {
      filters.push(
        sql`not exists (select 1 from ${caseReads} where ${caseReads.caseId} = ${cases.id} and ${caseReads.userId} = ${params.unreadByUserId})`,
      );
    }
    if (params.newEmailsOnly && params.newEmailsByUserId) {
      // Correos entrantes posteriores a la última lectura del usuario en casos
      // que ya había abierto (los nunca abiertos usan el filtro «No leídos»).
      filters.push(
        sql`exists (select 1 from ${emailMessages} inner join ${caseReads} on ${caseReads.caseId} = ${emailMessages.caseId} and ${caseReads.userId} = ${params.newEmailsByUserId} where ${emailMessages.caseId} = ${cases.id} and ${emailMessages.direction} = 'INBOUND' and ${INBOUND_EFFECTIVE_AT} > ${caseReads.readAt})`,
      );
    }
    if (params.risk === 'OVERDUE') {
      filters.push(inArray(cases.status, [...OPEN_STATUSES]), lt(cases.deadlineAt, sql`now()`));
    } else if (params.risk === 'GOAL_BREACHED') {
      filters.push(
        inArray(cases.status, [...OPEN_STATUSES]),
        lt(cases.internalGoalAt, sql`now()`),
        or(isNull(cases.deadlineAt), gte(cases.deadlineAt, sql`now()`)) as SQL,
      );
    } else if (params.risk === 'AT_RISK') {
      // Aproximación SQL al 70 % de la ventana de meta interna (en tiempo calendario);
      // el riesgo exacto en días hábiles se calcula en el servicio y se devuelve en el DTO.
      filters.push(
        inArray(cases.status, [...OPEN_STATUSES]),
        sql`unix_timestamp(${cases.internalGoalAt}) is not null`,
        sql`unix_timestamp(${cases.receivedAt}) + (unix_timestamp(${cases.internalGoalAt}) - unix_timestamp(${cases.receivedAt})) * 0.7 <= unix_timestamp()`,
        gte(cases.internalGoalAt, sql`now()`),
      );
    }
    if (params.search) {
      const pattern = escapeLike(params.search);
      const searchFilter = or(
        like(cases.radicado, pattern),
        like(cases.subject, pattern),
        like(cases.senderEmail, pattern),
        like(cases.senderName, pattern),
      );
      if (searchFilter) filters.push(searchFilter);
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (params.page - 1) * params.pageSize;

    // Última actividad: el mayor entre recepción del caso, último correo
    // entrante y última respuesta enviada (ADR-038).
    const lastActivity = sql`greatest(${cases.receivedAt}, coalesce((select max(${INBOUND_EFFECTIVE_AT}) from ${emailMessages} where ${emailMessages.caseId} = ${cases.id} and ${emailMessages.direction} = 'INBOUND'), ${cases.receivedAt}), coalesce((select max(${SENT_RESPONSE_AT}) from ${caseResponses} where ${caseResponses.caseId} = ${cases.id} and ${caseResponses.status} = 'SENT'), ${cases.receivedAt}))`;

    const orderBy =
      params.sort === 'deadline'
        ? [sql`${cases.deadlineAt} is null`, asc(cases.deadlineAt), desc(cases.receivedAt)]
        : params.sort === 'oldest'
          ? [asc(cases.receivedAt), desc(cases.id)]
          : params.sort === 'activity'
            ? [desc(lastActivity), desc(cases.receivedAt), desc(cases.id)]
            : [desc(cases.receivedAt), desc(cases.id)];

    const rows = await this.baseQuery()
      .where(where)
      .orderBy(...orderBy)
      .limit(params.pageSize)
      .offset(offset);

    const totalRows = await this.db.select({ value: count() }).from(cases).where(where);
    const total = totalRows[0]?.value ?? 0;

    return { items: rows.map(mapCase), total };
  }

  async nextRadicado(clientId: string, year: number): Promise<number> {
    return this.db.transaction(async (tx) => {
      await tx
        .insert(radicadoSequences)
        .values({ clientId, year, lastValue: 1 })
        .onDuplicateKeyUpdate({ set: { lastValue: sql`last_value + 1` } });

      const rows = await tx
        .select({ lastValue: radicadoSequences.lastValue })
        .from(radicadoSequences)
        .where(and(eq(radicadoSequences.clientId, clientId), eq(radicadoSequences.year, year)))
        .limit(1);

      return rows[0]?.lastValue ?? 1;
    });
  }

  async create(data: CreateCaseData): Promise<CaseRecord> {
    await this.db.transaction(async (tx) => {
      await tx.insert(cases).values({
        id: data.id,
        radicado: data.radicado,
        clientId: data.clientId,
        pqrTypeId: data.pqrTypeId,
        status: 'RADICADA',
        classificationStatus: 'CLASSIFIED',
        origin: 'MANUAL',
        subject: data.subject,
        senderEmail: data.senderEmail,
        senderName: data.senderName,
        receivedAt: data.receivedAt,
        dateHeader: data.receivedAt,
        deadlineAt: data.deadlineAt,
        internalGoalAt: data.internalGoalAt,
      });

      await tx.insert(caseEvents).values({
        caseId: data.id,
        eventType: 'CREATED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.receivedAt,
        afterJson: {
          radicado: data.radicado,
          status: 'RADICADA',
          clientId: data.clientId,
          pqrTypeId: data.pqrTypeId,
        },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });

    const created = await this.findById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el caso recién creado');
    }
    return created;
  }

  async listReadCaseIds(userId: string, caseIds: string[]): Promise<string[]> {
    if (caseIds.length === 0) return [];
    const rows = await this.db
      .select({ caseId: caseReads.caseId })
      .from(caseReads)
      .where(and(eq(caseReads.userId, userId), inArray(caseReads.caseId, caseIds)));
    return rows.map((row) => row.caseId);
  }

  async getCaseReadAt(userId: string, caseId: string): Promise<Date | null> {
    const rows = await this.db
      .select({ readAt: caseReads.readAt })
      .from(caseReads)
      .where(and(eq(caseReads.userId, userId), eq(caseReads.caseId, caseId)))
      .limit(1);
    return rows[0]?.readAt ?? null;
  }

  async markCaseRead(userId: string, caseId: string, at: Date): Promise<void> {
    await this.db
      .insert(caseReads)
      .values({ caseId, userId, readAt: at })
      .onDuplicateKeyUpdate({ set: { readAt: at } });
  }

  async threadStats(caseIds: string[], viewerUserId?: string): Promise<CaseThreadStatsRecord[]> {
    if (caseIds.length === 0) return [];

    const inboundRows = await this.db
      .select({
        caseId: emailMessages.caseId,
        value: count(),
        lastAt: sql<Date | string | null>`max(${INBOUND_EFFECTIVE_AT})`,
      })
      .from(emailMessages)
      .where(and(inArray(emailMessages.caseId, caseIds), eq(emailMessages.direction, 'INBOUND')))
      .groupBy(emailMessages.caseId);

    const sentRows = await this.db
      .select({
        caseId: caseResponses.caseId,
        value: count(),
        lastAt: sql<Date | string | null>`max(${SENT_RESPONSE_AT})`,
      })
      .from(caseResponses)
      .where(and(inArray(caseResponses.caseId, caseIds), eq(caseResponses.status, 'SENT')))
      .groupBy(caseResponses.caseId);

    const newRows = viewerUserId
      ? await this.db
          .select({ caseId: emailMessages.caseId, value: count() })
          .from(emailMessages)
          .innerJoin(
            caseReads,
            and(eq(caseReads.caseId, emailMessages.caseId), eq(caseReads.userId, viewerUserId)),
          )
          .where(
            and(
              inArray(emailMessages.caseId, caseIds),
              eq(emailMessages.direction, 'INBOUND'),
              sql`${INBOUND_EFFECTIVE_AT} > ${caseReads.readAt}`,
            ),
          )
          .groupBy(emailMessages.caseId)
      : [];

    const byCase = new Map<string, CaseThreadStatsRecord>();
    const ensure = (caseId: string): CaseThreadStatsRecord => {
      let stats = byCase.get(caseId);
      if (!stats) {
        stats = {
          caseId,
          inboundCount: 0,
          sentResponseCount: 0,
          lastInboundAt: null,
          lastSentResponseAt: null,
          newEmailCount: 0,
        };
        byCase.set(caseId, stats);
      }
      return stats;
    };

    for (const row of inboundRows) {
      const stats = ensure(row.caseId);
      stats.inboundCount = Number(row.value ?? 0);
      stats.lastInboundAt = asDate(row.lastAt);
    }
    for (const row of sentRows) {
      const stats = ensure(row.caseId);
      stats.sentResponseCount = Number(row.value ?? 0);
      stats.lastSentResponseAt = asDate(row.lastAt);
    }
    for (const row of newRows) {
      ensure(row.caseId).newEmailCount = Number(row.value ?? 0);
    }

    return [...byCase.values()];
  }

  async findByRadicado(radicado: string): Promise<{ id: string } | null> {
    const rows = await this.db
      .select({ id: cases.id })
      .from(cases)
      .where(eq(cases.radicado, radicado))
      .limit(1);
    return rows[0] ?? null;
  }

  async createMigratedCase(data: CreateMigratedCaseData): Promise<CaseRecord> {
    await this.db.transaction(async (tx) => {
      await tx.insert(cases).values({
        id: data.id,
        radicado: data.radicado,
        clientId: data.clientId,
        pqrTypeId: data.pqrTypeId,
        assigneeId: data.assigneeId,
        status: data.status,
        classificationStatus: data.classificationStatus,
        origin: 'MIGRATED',
        subject: data.subject,
        senderEmail: data.senderEmail,
        senderName: data.senderName,
        receivedAt: data.receivedAt,
        dateHeader: data.receivedAt,
        deadlineAt: data.deadlineAt,
        internalGoalAt: data.internalGoalAt,
        closedAt: data.closedAt,
      });

      if (data.description) {
        await tx.insert(caseNotes).values({
          id: randomUUID(),
          caseId: data.id,
          authorId: data.actorUserId,
          body: data.description,
        });
      }

      await tx.insert(caseEvents).values({
        caseId: data.id,
        eventType: 'CREATED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.receivedAt,
        afterJson: {
          source: 'SPREADSHEET_IMPORT',
          rowNumber: data.rowNumber,
          radicado: data.radicado,
          status: data.status,
          clientId: data.clientId,
          pqrTypeId: data.pqrTypeId,
          classificationStatus: data.classificationStatus,
        },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });

    const created = await this.findById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el caso migrado recién creado');
    }
    return created;
  }

  async addNote(
    caseId: string,
    authorId: string,
    body: string,
    event?: AddNoteEventData,
  ): Promise<CaseNoteRecord> {
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.insert(caseNotes).values({ id, caseId, authorId, body });

      if (event) {
        await tx.insert(caseEvents).values({
          caseId,
          eventType: 'NOTE_ADDED',
          actorUserId: authorId,
          actorRole: event.actorRole,
          occurredAt: event.at,
          ip: event.context.ip ?? null,
          userAgent: event.context.userAgent ?? null,
          requestId: event.context.requestId ?? null,
        });
      }
    });
    const rows = await this.db
      .select({
        id: caseNotes.id,
        authorId: caseNotes.authorId,
        authorName: noteAuthors.fullName,
        body: caseNotes.body,
        createdAt: caseNotes.createdAt,
      })
      .from(caseNotes)
      .leftJoin(noteAuthors, eq(caseNotes.authorId, noteAuthors.id))
      .where(eq(caseNotes.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw new Error('No se pudo recuperar la nota recién creada');
    }
    return row;
  }

  async createResponseDraft(data: CreateCaseResponseData): Promise<void> {
    await this.db.insert(caseResponses).values({
      id: data.id,
      caseId: data.caseId,
      authorId: data.authorId,
      status: 'DRAFT',
      subject: data.subject,
      bodyText: data.bodyText,
      recipientsJson: data.recipients,
      ccJson: data.cc,
      attachmentsJson: data.attachments,
    });
  }

  async markResponseSent(data: MarkResponseSentData): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(caseResponses)
        .set({
          status: 'SENT',
          sentAt: data.at,
          providerMessageId: data.providerMessageId,
          failureReason: null,
        })
        .where(eq(caseResponses.id, data.responseId));

      // El último mensaje del hilo pasa a ser el nuestro: la próxima respuesta
      // y las contestaciones del cliente se encadenan a él.
      await tx
        .update(cases)
        .set({ lastMessageId: data.providerMessageId })
        .where(eq(cases.id, data.caseId));

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'RESPONSE_SENT',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.at,
        afterJson: { responseId: data.responseId, providerMessageId: data.providerMessageId },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });
  }

  async markResponseFailed(data: MarkResponseFailedData): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(caseResponses)
        .set({ status: 'FAILED', failureReason: data.reason })
        .where(eq(caseResponses.id, data.responseId));

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'RESPONSE_FAILED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.at,
        afterJson: { responseId: data.responseId, reason: data.reason },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });
  }

  async getThreadHeaders(caseId: string): Promise<ThreadHeaders> {
    const rows = await this.db
      .select({
        lastMessageId: cases.lastMessageId,
        threadRootMessageId: cases.threadRootMessageId,
      })
      .from(cases)
      .where(eq(cases.id, caseId))
      .limit(1);
    return rows[0] ?? { lastMessageId: null, threadRootMessageId: null };
  }

  async listResponses(caseId: string): Promise<CaseResponseRecord[]> {
    const rows = await this.db
      .select({
        id: caseResponses.id,
        authorId: caseResponses.authorId,
        authorName: noteAuthors.fullName,
        status: caseResponses.status,
        subject: caseResponses.subject,
        bodyText: caseResponses.bodyText,
        recipientsJson: caseResponses.recipientsJson,
        ccJson: caseResponses.ccJson,
        attachmentsJson: caseResponses.attachmentsJson,
        sentAt: caseResponses.sentAt,
        providerMessageId: caseResponses.providerMessageId,
        failureReason: caseResponses.failureReason,
        createdAt: caseResponses.createdAt,
      })
      .from(caseResponses)
      .leftJoin(noteAuthors, eq(caseResponses.authorId, noteAuthors.id))
      .where(eq(caseResponses.caseId, caseId))
      .orderBy(asc(caseResponses.createdAt));

    return rows.map((row) => ({
      id: row.id,
      authorId: row.authorId,
      authorName: row.authorName,
      status: row.status,
      subject: row.subject,
      bodyText: row.bodyText,
      recipients: Array.isArray(row.recipientsJson) ? (row.recipientsJson as string[]) : [],
      cc: Array.isArray(row.ccJson) ? (row.ccJson as string[]) : [],
      attachments: Array.isArray(row.attachmentsJson) ? row.attachmentsJson : [],
      sentAt: row.sentAt,
      providerMessageId: row.providerMessageId,
      failureReason: row.failureReason,
      createdAt: row.createdAt,
    }));
  }

  async countSentResponses(caseId: string): Promise<number> {
    const rows = await this.db
      .select({ value: count() })
      .from(caseResponses)
      .where(and(eq(caseResponses.caseId, caseId), eq(caseResponses.status, 'SENT')));
    return rows[0]?.value ?? 0;
  }

  async listEmails(caseId: string): Promise<CaseEmailRecord[]> {
    const rows = await this.db
      .select({
        id: emailMessages.id,
        direction: emailMessages.direction,
        fromEmail: emailMessages.fromEmail,
        fromName: emailMessages.fromName,
        toJson: emailMessages.toJson,
        ccJson: emailMessages.ccJson,
        subject: emailMessages.subject,
        bodyText: emailMessages.bodyText,
        bodyHtmlPath: emailMessages.bodyHtmlPath,
        messageId: emailMessages.messageId,
        inReplyTo: emailMessages.inReplyTo,
        sentAt: emailMessages.sentAt,
        receivedAt: emailMessages.receivedAt,
        createdAt: emailMessages.createdAt,
      })
      .from(emailMessages)
      .where(eq(emailMessages.caseId, caseId))
      .orderBy(asc(emailMessages.createdAt));

    if (rows.length === 0) return [];

    const attachmentRows = await this.db
      .select({
        id: attachments.id,
        emailMessageId: attachments.emailMessageId,
        filename: attachments.filename,
        contentType: attachments.contentType,
        sizeBytes: attachments.sizeBytes,
      })
      .from(attachments)
      .where(
        inArray(
          attachments.emailMessageId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(attachments.filename));

    const byEmail = new Map<string, CaseEmailRecord['attachments']>();
    for (const attachment of attachmentRows) {
      const list = byEmail.get(attachment.emailMessageId) ?? [];
      list.push({
        id: attachment.id,
        filename: attachment.filename,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
      });
      byEmail.set(attachment.emailMessageId, list);
    }

    return rows.map((row) => {
      const caseAttachments = byEmail.get(row.id) ?? [];
      return {
        id: row.id,
        direction: row.direction,
        fromEmail: row.fromEmail,
        fromName: row.fromName,
        to: Array.isArray(row.toJson) ? (row.toJson as string[]) : [],
        cc: Array.isArray(row.ccJson) ? (row.ccJson as string[]) : [],
        subject: row.subject,
        bodyText: row.bodyText,
        hasHtml: Boolean(row.bodyHtmlPath),
        messageId: row.messageId,
        inReplyTo: row.inReplyTo,
        sentAt: row.sentAt,
        receivedAt: row.receivedAt,
        createdAt: row.createdAt,
        attachmentCount: caseAttachments.length,
        attachments: caseAttachments,
      };
    });
  }

  async findAttachment(
    caseId: string,
    emailId: string,
    attachmentId: string,
  ): Promise<StoredCaseFile | null> {
    const rows = await this.db
      .select({
        filename: attachments.filename,
        contentType: attachments.contentType,
        storageKey: attachments.storageKey,
      })
      .from(attachments)
      .innerJoin(emailMessages, eq(attachments.emailMessageId, emailMessages.id))
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(emailMessages.id, emailId),
          eq(emailMessages.caseId, caseId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async findRawEmail(caseId: string, emailId: string): Promise<StoredCaseFile | null> {
    const rows = await this.db
      .select({ rawPath: emailMessages.rawPath })
      .from(emailMessages)
      .where(and(eq(emailMessages.id, emailId), eq(emailMessages.caseId, caseId)))
      .limit(1);
    const rawPath = rows[0]?.rawPath;
    if (!rawPath) return null;
    return { filename: 'correo-original.eml', contentType: 'message/rfc822', storageKey: rawPath };
  }

  async findEmailHtmlPath(
    caseId: string,
    emailId: string,
  ): Promise<{ storageKey: string | null } | null> {
    const rows = await this.db
      .select({ storageKey: emailMessages.bodyHtmlPath })
      .from(emailMessages)
      .where(and(eq(emailMessages.id, emailId), eq(emailMessages.caseId, caseId)))
      .limit(1);
    return rows[0] ?? null;
  }

  async listOpenCases(): Promise<CaseRecord[]> {
    const rows = await this.baseQuery()
      .where(inArray(cases.status, [...OPEN_STATUSES]))
      .orderBy(sql`${cases.deadlineAt} is null`, asc(cases.deadlineAt));
    return rows.map(mapCase);
  }

  async createAlertIfAbsent(data: CreateAlertData): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: alerts.id })
        .from(alerts)
        .where(eq(alerts.dedupeKey, data.dedupeKey))
        .limit(1);
      if (existing.length > 0) {
        return false;
      }

      await tx.insert(alerts).values({
        id: data.id,
        caseId: data.caseId,
        threshold: data.threshold,
        dedupeKey: data.dedupeKey,
        status: 'PENDING',
      });

      if (data.notificationUserId && data.notificationTitle) {
        await tx.insert(notifications).values({
          id: randomUUID(),
          userId: data.notificationUserId,
          caseId: data.caseId,
          type: 'CASE_ALERT',
          title: data.notificationTitle,
          body: data.notificationBody,
        });
      }

      return true;
    });
  }

  async classify(data: ClassifyCaseData): Promise<CaseRecord> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(cases)
        .set({
          clientId: data.clientId,
          pqrTypeId: data.pqrTypeId,
          classificationStatus: 'CLASSIFIED',
          radicado: data.radicado,
          deadlineAt: data.deadlineAt,
          internalGoalAt: data.internalGoalAt,
          version: sql`${cases.version} + 1`,
        })
        .where(eq(cases.id, data.caseId));

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'CLASSIFIED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.at,
        afterJson: {
          clientId: data.clientId,
          pqrTypeId: data.pqrTypeId,
          radicado: data.radicado,
          classificationStatus: 'CLASSIFIED',
          classificationOrigin: data.classificationOrigin ?? 'MANUAL',
          ...(data.signals && data.signals.length > 0 ? { signals: data.signals } : {}),
        },
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });

    const updated = await this.findById(data.caseId);
    if (!updated) {
      throw new Error('No se pudo recuperar el caso clasificado');
    }
    return updated;
  }

  async assign(data: AssignCaseData): Promise<CaseRecord> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(caseAssignments)
        .set({ unassignedAt: data.at })
        .where(and(eq(caseAssignments.caseId, data.caseId), isNull(caseAssignments.unassignedAt)));

      await tx.insert(caseAssignments).values({
        id: randomUUID(),
        caseId: data.caseId,
        assigneeId: data.assigneeId,
        assignedById: data.assignedById,
        reason: data.reason,
        assignedAt: data.at,
      });

      await tx
        .update(cases)
        .set({
          assigneeId: data.assigneeId,
          status: data.nextStatus,
          version: sql`${cases.version} + 1`,
        })
        .where(eq(cases.id, data.caseId));

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'ASSIGNED',
        actorUserId: data.assignedById,
        actorRole: data.actorRole,
        occurredAt: data.at,
        beforeJson: { assigneeId: data.previousAssigneeId },
        afterJson: { assigneeId: data.assigneeId, status: data.nextStatus },
        metadataJson: data.reason ? { reason: data.reason } : null,
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });

    const updated = await this.findById(data.caseId);
    if (!updated) {
      throw new Error('No se pudo recuperar el caso asignado');
    }
    return updated;
  }

  async transition(data: TransitionCaseData): Promise<CaseRecord> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(cases)
        .set({
          status: data.toStatus,
          version: sql`${cases.version} + 1`,
          ...(data.closedAt ? { closedAt: data.closedAt } : {}),
          ...(data.reopenedAt ? { reopenedAt: data.reopenedAt } : {}),
        })
        .where(eq(cases.id, data.caseId));

      await tx.insert(caseEvents).values({
        caseId: data.caseId,
        eventType: 'STATUS_CHANGED',
        actorUserId: data.actorUserId,
        actorRole: data.actorRole,
        occurredAt: data.at,
        afterJson: { status: data.toStatus },
        metadataJson: data.note ? { note: data.note } : null,
        ip: data.context.ip ?? null,
        userAgent: data.context.userAgent ?? null,
        requestId: data.context.requestId ?? null,
      });
    });

    const updated = await this.findById(data.caseId);
    if (!updated) {
      throw new Error('No se pudo recuperar el caso actualizado');
    }
    return updated;
  }

  async listEvents(caseId: string): Promise<CaseEventRecord[]> {
    const rows = await this.db
      .select({
        id: caseEvents.id,
        eventType: caseEvents.eventType,
        actorUserId: caseEvents.actorUserId,
        actorRole: caseEvents.actorRole,
        occurredAt: caseEvents.occurredAt,
        before: caseEvents.beforeJson,
        after: caseEvents.afterJson,
        metadata: caseEvents.metadataJson,
      })
      .from(caseEvents)
      .where(eq(caseEvents.caseId, caseId))
      .orderBy(asc(caseEvents.id));
    return rows;
  }

  async listNotes(caseId: string): Promise<CaseNoteRecord[]> {
    return this.db
      .select({
        id: caseNotes.id,
        authorId: caseNotes.authorId,
        authorName: noteAuthors.fullName,
        body: caseNotes.body,
        createdAt: caseNotes.createdAt,
      })
      .from(caseNotes)
      .leftJoin(noteAuthors, eq(caseNotes.authorId, noteAuthors.id))
      .where(eq(caseNotes.caseId, caseId))
      .orderBy(asc(caseNotes.createdAt));
  }

  async listAssignments(caseId: string): Promise<CaseAssignmentRecord[]> {
    return this.db
      .select({
        id: caseAssignments.id,
        assigneeId: caseAssignments.assigneeId,
        assigneeName: assigneeUsers.fullName,
        assignedById: caseAssignments.assignedById,
        reason: caseAssignments.reason,
        assignedAt: caseAssignments.assignedAt,
        unassignedAt: caseAssignments.unassignedAt,
      })
      .from(caseAssignments)
      .leftJoin(assigneeUsers, eq(caseAssignments.assigneeId, assigneeUsers.id))
      .where(eq(caseAssignments.caseId, caseId))
      .orderBy(desc(caseAssignments.assignedAt));
  }

  async findClientById(id: string): Promise<ClientDto | null> {
    const rows = await this.db.select().from(clients).where(eq(clients.id, id)).limit(1);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          name: row.name,
          code: row.code,
          radicadoFormat: row.radicadoFormat,
          active: row.active,
        }
      : null;
  }

  async findClientByCode(code: string): Promise<ClientDto | null> {
    const rows = await this.db.select().from(clients).where(eq(clients.code, code)).limit(1);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          name: row.name,
          code: row.code,
          radicadoFormat: row.radicadoFormat,
          active: row.active,
        }
      : null;
  }

  async listClients(): Promise<ClientDto[]> {
    const rows = await this.db
      .select()
      .from(clients)
      .where(eq(clients.active, true))
      .orderBy(asc(clients.name));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      radicadoFormat: row.radicadoFormat,
      active: row.active,
    }));
  }

  async createClient(data: CreateClientData): Promise<ClientDto> {
    await this.db.insert(clients).values({
      id: data.id,
      name: data.name,
      code: data.code,
      radicadoFormat: data.radicadoFormat,
      active: true,
    });
    const created = await this.findClientById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el cliente recién creado');
    }
    return created;
  }

  async findPqrTypeById(id: string): Promise<PqrTypeDto | null> {
    const rows = await this.db.select().from(pqrTypes).where(eq(pqrTypes.id, id)).limit(1);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          code: row.code,
          name: row.name,
          description: row.description,
          active: row.active,
        }
      : null;
  }

  async findPqrTypeByCode(code: string): Promise<PqrTypeDto | null> {
    const rows = await this.db.select().from(pqrTypes).where(eq(pqrTypes.code, code)).limit(1);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          code: row.code,
          name: row.name,
          description: row.description,
          active: row.active,
        }
      : null;
  }

  async listPqrTypes(): Promise<PqrTypeDto[]> {
    const rows = await this.db
      .select()
      .from(pqrTypes)
      .where(eq(pqrTypes.active, true))
      .orderBy(asc(pqrTypes.name));
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
      active: row.active,
    }));
  }

  async createPqrType(data: CreatePqrTypeData): Promise<PqrTypeDto> {
    await this.db.insert(pqrTypes).values({
      id: data.id,
      code: data.code,
      name: data.name,
      description: data.description,
      active: true,
    });
    const created = await this.findPqrTypeById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar el tipo recién creado');
    }
    return created;
  }

  async findActiveUser(id: string): Promise<AssignableUserRecord | null> {
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
      })
      .from(users)
      .where(and(eq(users.id, id), eq(users.active, true)))
      .limit(1);
    return rows[0] ?? null;
  }

  async listAssignableUsers(): Promise<AssignableUserRecord[]> {
    return this.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
      })
      .from(users)
      .where(eq(users.active, true))
      .orderBy(asc(users.fullName));
  }

  async findSlaRule(
    clientId: string,
    pqrTypeId: string,
    onDateKey: string,
  ): Promise<SlaRuleRecord | null> {
    const rows = await this.db
      .select({
        businessDays: slaRules.businessDays,
        internalGoalDays: slaRules.internalGoalDays,
      })
      .from(slaRules)
      .where(
        and(
          eq(slaRules.clientId, clientId),
          eq(slaRules.pqrTypeId, pqrTypeId),
          eq(slaRules.active, true),
          lte(slaRules.validFrom, onDateKey),
          or(isNull(slaRules.validTo), gte(slaRules.validTo, onDateKey)),
        ),
      )
      .orderBy(desc(slaRules.validFrom))
      .limit(1);
    return rows[0] ?? null;
  }

  async getSettingNumber(key: string): Promise<number | null> {
    const rows = await this.db
      .select({ valueJson: settings.valueJson })
      .from(settings)
      .where(eq(settings.key, key))
      .limit(1);
    const value = rows[0]?.valueJson;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  async getSettingJson(key: string): Promise<unknown | null> {
    const rows = await this.db
      .select({ valueJson: settings.valueJson })
      .from(settings)
      .where(eq(settings.key, key))
      .limit(1);
    return rows[0]?.valueJson ?? null;
  }

  async setSettingJson(key: string, value: unknown, updatedById: string | null): Promise<void> {
    await this.db
      .insert(settings)
      .values({ key, valueJson: value, updatedById })
      .onDuplicateKeyUpdate({
        set: { valueJson: value, updatedById },
      });
  }

  async listHolidayKeys(fromYear: number, toYear: number): Promise<string[]> {
    const rows = await this.db
      .select({ date: holidays.date })
      .from(holidays)
      .where(and(gte(holidays.year, fromYear), lte(holidays.year, toYear)));
    return rows.map((row) => row.date);
  }

  private responseTemplateSelection() {
    return {
      id: responseTemplates.id,
      clientId: responseTemplates.clientId,
      clientName: clients.name,
      clientCode: clients.code,
      pqrTypeId: responseTemplates.pqrTypeId,
      pqrTypeName: pqrTypes.name,
      pqrTypeCode: pqrTypes.code,
      name: responseTemplates.name,
      subject: responseTemplates.subject,
      body: responseTemplates.body,
      active: responseTemplates.active,
      createdAt: responseTemplates.createdAt,
      updatedAt: responseTemplates.updatedAt,
    };
  }

  async findResponseTemplateById(id: string): Promise<ResponseTemplateRecord | null> {
    const rows = await this.db
      .select(this.responseTemplateSelection())
      .from(responseTemplates)
      .leftJoin(clients, eq(responseTemplates.clientId, clients.id))
      .leftJoin(pqrTypes, eq(responseTemplates.pqrTypeId, pqrTypes.id))
      .where(eq(responseTemplates.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async listActiveResponseTemplatesForCase(
    clientId: string | null,
    pqrTypeId: string | null,
  ): Promise<ResponseTemplateRecord[]> {
    const rows = await this.db
      .select(this.responseTemplateSelection())
      .from(responseTemplates)
      .leftJoin(clients, eq(responseTemplates.clientId, clients.id))
      .leftJoin(pqrTypes, eq(responseTemplates.pqrTypeId, pqrTypes.id))
      .where(eq(responseTemplates.active, true))
      .orderBy(asc(responseTemplates.name));

    // Aplican las plantillas generales y las acotadas al cliente/tipo del
    // caso; primero las más específicas.
    const specificity = (row: ResponseTemplateRecord): number =>
      (row.clientId ? 2 : 0) + (row.pqrTypeId ? 1 : 0);

    return rows
      .filter(
        (row) =>
          (row.clientId === null || row.clientId === clientId) &&
          (row.pqrTypeId === null || row.pqrTypeId === pqrTypeId),
      )
      .map((row) => ({ row, score: specificity(row) }))
      .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name))
      .map((entry) => entry.row);
  }
}
