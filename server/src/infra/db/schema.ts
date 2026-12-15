import type { CaseStatus, ResponseAttachmentRef, Role, StoredMailFields } from '@pqr/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  datetime,
  index,
  int,
  json,
  longtext,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

function primaryId() {
  return char('id', { length: 36 }).primaryKey();
}

function timestamps() {
  return {
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)`),
  };
}

export const users = mysqlTable(
  'users',
  {
    id: primaryId(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    role: varchar('role', { length: 32 }).$type<Role>().notNull(),
    active: boolean('active').notNull().default(true),
    tokenVersion: int('token_version').notNull().default(0),
    lastLoginAt: datetime('last_login_at', { fsp: 3 }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('users_email_uq').on(table.email),
    index('users_role_idx').on(table.role),
    check(
      'users_role_chk',
      sql`${table.role} in ('AUXILIAR', 'COORDINADOR', 'ADMINISTRADOR', 'AUDITOR')`,
    ),
  ],
);

export const refreshTokens = mysqlTable(
  'refresh_tokens',
  {
    id: primaryId(),
    userId: char('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { fsp: 3 }).notNull(),
    revokedAt: datetime('revoked_at', { fsp: 3 }),
    replacedByTokenHash: char('replaced_by_token_hash', { length: 64 }),
    userAgent: varchar('user_agent', { length: 512 }),
    ip: varchar('ip', { length: 45 }),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    uniqueIndex('refresh_tokens_hash_uq').on(table.tokenHash),
    index('refresh_tokens_user_idx').on(table.userId),
    index('refresh_tokens_expires_idx').on(table.expiresAt),
  ],
);

export const clients = mysqlTable(
  'clients',
  {
    id: primaryId(),
    name: varchar('name', { length: 120 }).notNull(),
    code: varchar('code', { length: 12 }).notNull(),
    radicadoFormat: varchar('radicado_format', { length: 64 })
      .notNull()
      .default('{prefix}-{year}-{seq:6}'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (table) => [uniqueIndex('clients_code_uq').on(table.code)],
);

export const pqrTypes = mysqlTable(
  'pqr_types',
  {
    id: primaryId(),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (table) => [uniqueIndex('pqr_types_code_uq').on(table.code)],
);

export const slaRules = mysqlTable(
  'sla_rules',
  {
    id: primaryId(),
    clientId: char('client_id', { length: 36 })
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    pqrTypeId: char('pqr_type_id', { length: 36 })
      .notNull()
      .references(() => pqrTypes.id, { onDelete: 'restrict' }),
    businessDays: int('business_days', { unsigned: true }).notNull(),
    internalGoalDays: int('internal_goal_days', { unsigned: true }).notNull().default(2),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('sla_rules_client_type_from_uq').on(
      table.clientId,
      table.pqrTypeId,
      table.validFrom,
    ),
    index('sla_rules_lookup_idx').on(table.clientId, table.pqrTypeId, table.active),
  ],
);

export const holidays = mysqlTable(
  'holidays',
  {
    date: date('date', { mode: 'string' }).primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    year: int('year').notNull(),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [index('holidays_year_idx').on(table.year)],
);

export const radicadoSequences = mysqlTable(
  'radicado_sequences',
  {
    clientId: char('client_id', { length: 36 })
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    year: int('year').notNull(),
    lastValue: int('last_value', { unsigned: true }).notNull().default(0),
    updatedAt: datetime('updated_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)`),
  },
  (table) => [primaryKey({ columns: [table.clientId, table.year], name: 'radicado_sequences_pk' })],
);

export const mailboxes = mysqlTable(
  'mailboxes',
  {
    id: primaryId(),
    name: varchar('name', { length: 120 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    purpose: varchar('purpose', { length: 32 }).notNull().default('PQR'),
    active: boolean('active').notNull().default(true),
    uidValidity: bigint('uid_validity', { mode: 'number', unsigned: true }).notNull().default(0),
    lastUid: bigint('last_uid', { mode: 'number', unsigned: true }).notNull().default(0),
    lastSyncedAt: datetime('last_synced_at', { fsp: 3 }),
    ...timestamps(),
  },
  (table) => [uniqueIndex('mailboxes_email_uq').on(table.email)],
);

export const cases = mysqlTable(
  'cases',
  {
    id: primaryId(),
    radicado: varchar('radicado', { length: 32 }),
    provisionalRadicado: varchar('provisional_radicado', { length: 32 }),
    clientId: char('client_id', { length: 36 }).references(() => clients.id, {
      onDelete: 'restrict',
    }),
    pqrTypeId: char('pqr_type_id', { length: 36 }).references(() => pqrTypes.id, {
      onDelete: 'restrict',
    }),
    status: varchar('status', { length: 32 }).$type<CaseStatus>().notNull().default('RADICADA'),
    classificationStatus: varchar('classification_status', { length: 20 })
      .$type<'PENDING' | 'CLASSIFIED'>()
      .notNull()
      .default('PENDING'),
    origin: varchar('origin', { length: 20 })
      .$type<'EMAIL' | 'MANUAL' | 'MIGRATED'>()
      .notNull()
      .default('EMAIL'),
    assigneeId: char('assignee_id', { length: 36 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    subject: varchar('subject', { length: 500 }).notNull(),
    senderEmail: varchar('sender_email', { length: 254 }).notNull(),
    senderName: varchar('sender_name', { length: 160 }),
    receivedAt: datetime('received_at', { fsp: 3 }).notNull(),
    dateHeader: datetime('date_header', { fsp: 3 }).notNull(),
    deadlineAt: datetime('deadline_at', { fsp: 3 }),
    internalGoalAt: datetime('internal_goal_at', { fsp: 3 }),
    closedAt: datetime('closed_at', { fsp: 3 }),
    reopenedAt: datetime('reopened_at', { fsp: 3 }),
    lastMessageId: varchar('last_message_id', { length: 998 }),
    threadRootMessageId: varchar('thread_root_message_id', { length: 998 }),
    threadRootHash: char('thread_root_hash', { length: 64 }),
    // Campos etiquetados extraídos del correo origen (RF-03); null en casos
    // manuales o correos sin campos reconocibles.
    mailFieldsJson: json('mail_fields_json').$type<StoredMailFields>(),
    version: int('version', { unsigned: true }).notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('cases_radicado_uq').on(table.radicado),
    uniqueIndex('cases_provisional_radicado_uq').on(table.provisionalRadicado),
    index('cases_classification_deadline_idx').on(table.classificationStatus, table.deadlineAt),
    index('cases_status_deadline_idx').on(table.status, table.deadlineAt),
    index('cases_assignee_status_idx').on(table.assigneeId, table.status),
    index('cases_client_idx').on(table.clientId),
    index('cases_pqr_type_idx').on(table.pqrTypeId),
    index('cases_deadline_idx').on(table.deadlineAt),
    index('cases_internal_goal_idx').on(table.internalGoalAt),
    index('cases_received_idx').on(table.receivedAt),
    index('cases_thread_root_idx').on(table.threadRootHash),
    index('cases_last_message_idx').on(sql`${table.lastMessageId}(191)`),
    index('cases_thread_root_message_idx').on(sql`${table.threadRootMessageId}(191)`),
    check(
      'cases_status_chk',
      sql`${table.status} in ('RADICADA', 'ASIGNADA', 'EN_GESTION', 'RESPONDIDA', 'CERRADA', 'REABIERTA')`,
    ),
    check(
      'cases_classification_chk',
      sql`${table.classificationStatus} in ('PENDING', 'CLASSIFIED')`,
    ),
    check('cases_origin_chk', sql`${table.origin} in ('EMAIL', 'MANUAL', 'MIGRATED')`),
  ],
);

// Lectura por usuario de un caso (nuevo/no leído en la bandeja, ADR-032):
// se registra al abrir el detalle; la ausencia de fila = no leído para ese usuario.
export const caseReads = mysqlTable(
  'case_reads',
  {
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    userId: char('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: datetime('read_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [primaryKey({ columns: [table.caseId, table.userId], name: 'case_reads_pk' })],
);

export const caseAssignments = mysqlTable(
  'case_assignments',
  {
    id: primaryId(),
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    assigneeId: char('assignee_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    // Nullable: la asignación automática del sistema no tiene usuario actor.
    assignedById: char('assigned_by_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    reason: varchar('reason', { length: 500 }),
    assignedAt: datetime('assigned_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    unassignedAt: datetime('unassigned_at', { fsp: 3 }),
  },
  (table) => [
    index('case_assignments_case_idx').on(table.caseId),
    index('case_assignments_assignee_idx').on(table.assigneeId),
  ],
);

export const caseNotes = mysqlTable(
  'case_notes',
  {
    id: primaryId(),
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    authorId: char('author_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    body: text('body').notNull(),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [index('case_notes_case_idx').on(table.caseId, table.createdAt)],
);

export const emailMessages = mysqlTable(
  'email_messages',
  {
    id: primaryId(),
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    mailboxId: char('mailbox_id', { length: 36 }).references(() => mailboxes.id, {
      onDelete: 'set null',
    }),
    direction: varchar('direction', { length: 12 }).$type<'INBOUND' | 'OUTBOUND'>().notNull(),
    messageId: varchar('message_id', { length: 998 }).notNull(),
    messageIdHash: char('message_id_hash', { length: 64 }).notNull(),
    fingerprint: char('fingerprint', { length: 64 }).notNull(),
    inReplyTo: varchar('in_reply_to', { length: 998 }),
    referencesHeader: text('references_header'),
    fromEmail: varchar('from_email', { length: 254 }).notNull(),
    fromName: varchar('from_name', { length: 160 }),
    toJson: json('to_json').notNull(),
    ccJson: json('cc_json'),
    subject: varchar('subject', { length: 500 }).notNull(),
    sentAt: datetime('sent_at', { fsp: 3 }),
    receivedAt: datetime('received_at', { fsp: 3 }),
    bodyText: longtext('body_text'),
    // El HTML del correo se guarda como archivo en almacenamiento de blobs;
    // en la base solo queda la clave relativa para no inflar tablas/respaldos.
    bodyHtmlPath: varchar('body_html_path', { length: 512 }),
    rawPath: varchar('raw_path', { length: 512 }),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    uniqueIndex('email_messages_mailbox_message_uq').on(table.mailboxId, table.messageIdHash),
    index('email_messages_case_idx').on(table.caseId, table.createdAt),
    index('email_messages_fingerprint_idx').on(table.mailboxId, table.fingerprint),
    index('email_messages_message_id_idx').on(sql`${table.messageId}(191)`),
    check('email_messages_direction_chk', sql`${table.direction} in ('INBOUND', 'OUTBOUND')`),
  ],
);

export const attachments = mysqlTable(
  'attachments',
  {
    id: primaryId(),
    emailMessageId: char('email_message_id', { length: 36 })
      .notNull()
      .references(() => emailMessages.id, { onDelete: 'cascade' }),
    filename: varchar('filename', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 120 }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number', unsigned: true }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [index('attachments_message_idx').on(table.emailMessageId)],
);

export const caseEvents = mysqlTable(
  'case_events',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    actorUserId: char('actor_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    actorRole: varchar('actor_role', { length: 32 }).$type<Role>(),
    occurredAt: datetime('occurred_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    beforeJson: json('before_json'),
    afterJson: json('after_json'),
    metadataJson: json('metadata_json'),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 512 }),
    requestId: varchar('request_id', { length: 100 }),
    hash: char('hash', { length: 64 }),
    prevHash: char('prev_hash', { length: 64 }),
  },
  (table) => [
    index('case_events_case_idx').on(table.caseId, table.occurredAt),
    index('case_events_actor_idx').on(table.actorUserId, table.occurredAt),
  ],
);

export const auditEvents = mysqlTable(
  'audit_events',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    actorUserId: char('actor_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    actorRole: varchar('actor_role', { length: 32 }).$type<Role>(),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: varchar('entity_id', { length: 64 }),
    beforeJson: json('before_json'),
    afterJson: json('after_json'),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 512 }),
    requestId: varchar('request_id', { length: 100 }),
    occurredAt: datetime('occurred_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    index('audit_events_actor_idx').on(table.actorUserId, table.occurredAt),
    index('audit_events_entity_idx').on(table.entityType, table.entityId),
  ],
);

export const caseResponses = mysqlTable(
  'case_responses',
  {
    id: primaryId(),
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    authorId: char('author_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 20 })
      .$type<'DRAFT' | 'PENDING_APPROVAL' | 'SENT' | 'FAILED'>()
      .notNull()
      .default('DRAFT'),
    subject: varchar('subject', { length: 500 }).notNull(),
    bodyText: longtext('body_text'),
    bodyHtml: longtext('body_html'),
    recipientsJson: json('recipients_json').notNull(),
    ccJson: json('cc_json'),
    // Adjuntos salientes (archivos del hilo) a enviar con la respuesta.
    attachmentsJson: json('attachments_json').$type<ResponseAttachmentRef[]>(),
    approvedById: char('approved_by_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: datetime('approved_at', { fsp: 3 }),
    sentAt: datetime('sent_at', { fsp: 3 }),
    providerMessageId: varchar('provider_message_id', { length: 998 }),
    failureReason: text('failure_reason'),
    ...timestamps(),
  },
  (table) => [
    index('case_responses_case_idx').on(table.caseId, table.createdAt),
    index('case_responses_provider_message_idx').on(sql`${table.providerMessageId}(191)`),
    check(
      'case_responses_status_chk',
      sql`${table.status} in ('DRAFT', 'PENDING_APPROVAL', 'SENT', 'FAILED')`,
    ),
  ],
);

export const responseTemplates = mysqlTable(
  'response_templates',
  {
    id: primaryId(),
    clientId: char('client_id', { length: 36 }).references(() => clients.id, {
      onDelete: 'set null',
    }),
    pqrTypeId: char('pqr_type_id', { length: 36 }).references(() => pqrTypes.id, {
      onDelete: 'set null',
    }),
    name: varchar('name', { length: 160 }).notNull(),
    subject: varchar('subject', { length: 500 }).notNull(),
    body: longtext('body').notNull(),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (table) => [index('response_templates_lookup_idx').on(table.clientId, table.pqrTypeId)],
);

export const notifications = mysqlTable(
  'notifications',
  {
    id: primaryId(),
    userId: char('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    caseId: char('case_id', { length: 36 }).references(() => cases.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 64 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body'),
    readAt: datetime('read_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.readAt)],
);

export const alerts = mysqlTable(
  'alerts',
  {
    id: primaryId(),
    caseId: char('case_id', { length: 36 })
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    threshold: varchar('threshold', { length: 20 }).notNull(),
    dedupeKey: varchar('dedupe_key', { length: 160 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    sentAt: datetime('sent_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    uniqueIndex('alerts_dedupe_uq').on(table.dedupeKey),
    index('alerts_case_idx').on(table.caseId),
    check('alerts_threshold_chk', sql`${table.threshold} in ('70', '100', 'OVERDUE')`),
  ],
);

export const dataAccessLogs = mysqlTable(
  'data_access_logs',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: char('user_id', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    caseId: char('case_id', { length: 36 }).references(() => cases.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 64 }).notNull(),
    fieldsJson: json('fields_json'),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 512 }),
    occurredAt: datetime('occurred_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [index('data_access_user_idx').on(table.userId, table.occurredAt)],
);

export const outboxMessages = mysqlTable(
  'outbox_messages',
  {
    id: primaryId(),
    type: varchar('type', { length: 64 }).notNull(),
    payloadJson: json('payload_json').notNull(),
    status: varchar('status', { length: 20 })
      .$type<'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'DEAD'>()
      .notNull()
      .default('PENDING'),
    availableAt: datetime('available_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    attempts: int('attempts', { unsigned: true }).notNull().default(0),
    lastError: text('last_error'),
    processedAt: datetime('processed_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    index('outbox_status_available_idx').on(table.status, table.availableAt),
    check(
      'outbox_status_chk',
      sql`${table.status} in ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD')`,
    ),
  ],
);

export const settings = mysqlTable('settings', {
  key: varchar('key', { length: 80 }).primaryKey(),
  valueJson: json('value_json').notNull(),
  updatedById: char('updated_by_id', { length: 36 }).references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedAt: datetime('updated_at', { fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)`),
});
