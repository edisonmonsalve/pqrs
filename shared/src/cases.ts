import { z } from 'zod';
import { emailSchema } from './auth.js';
import type { Role } from './roles.js';
import { businessDaysBetween, type HolidaySet } from './terms.js';

export const CASE_STATUSES = [
  'RADICADA',
  'ASIGNADA',
  'EN_GESTION',
  'RESPONDIDA',
  'CERRADA',
  'REABIERTA',
] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  RADICADA: 'Radicada',
  ASIGNADA: 'Asignada',
  EN_GESTION: 'En gestión',
  RESPONDIDA: 'Respondida',
  CERRADA: 'Cerrada',
  REABIERTA: 'Reabierta',
};

export const OPEN_CASE_STATUSES = ['RADICADA', 'ASIGNADA', 'EN_GESTION', 'REABIERTA'] as const;

export const CLOSED_CASE_STATUSES = ['RESPONDIDA', 'CERRADA'] as const;

export const CASE_TRANSITIONS: Readonly<Record<CaseStatus, readonly CaseStatus[]>> = {
  RADICADA: ['ASIGNADA'],
  ASIGNADA: ['EN_GESTION'],
  EN_GESTION: ['RESPONDIDA'],
  RESPONDIDA: ['CERRADA', 'REABIERTA'],
  CERRADA: ['REABIERTA'],
  REABIERTA: ['EN_GESTION'],
};

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return CASE_TRANSITIONS[from].includes(to);
}

export function isOpenStatus(status: CaseStatus): boolean {
  return (OPEN_CASE_STATUSES as readonly CaseStatus[]).includes(status);
}

export function isClosedStatus(status: CaseStatus): boolean {
  return (CLOSED_CASE_STATUSES as readonly CaseStatus[]).includes(status);
}

// ---------------------------------------------------------------------------
// Contratos de casos (bandeja) y datos de referencia.
// Los plazos se calculan en el servidor con las reglas parametrizadas
// (sla_rules/holidays/settings); aquí solo viaja el contrato.
// ---------------------------------------------------------------------------

export const createCaseSchema = z.object({
  clientId: z.string().uuid(),
  pqrTypeId: z.string().uuid(),
  subject: z.string().trim().min(5).max(500),
  senderEmail: emailSchema,
  senderName: z.string().trim().min(3).max(160).optional(),
  receivedAt: z.string().datetime().optional(),
  description: z.string().trim().min(1).max(20000).optional(),
});

export type CreateCaseInput = z.infer<typeof createCaseSchema>;

export const CASE_RISKS = ['AT_RISK', 'GOAL_BREACHED', 'OVERDUE'] as const;

export type CaseRisk = (typeof CASE_RISKS)[number];

export const CASE_RISK_LABELS: Record<CaseRisk, string> = {
  AT_RISK: 'En riesgo',
  GOAL_BREACHED: 'Meta interna vencida',
  OVERDUE: 'Vencido',
};

/**
 * Riesgo provisional de un caso abierto (pendiente de validación de Discol):
 * - OVERDUE: pasó la fecha límite legal.
 * - GOAL_BREACHED: pasó la meta interna, pero no la fecha límite.
 * - AT_RISK: se alcanzó el 70 % de los días hábiles de la meta interna.
 * Los casos cerrados no tienen riesgo.
 */
export function computeCaseRisk(params: {
  status: CaseStatus;
  receivedAt: Date;
  internalGoalAt: Date | null;
  deadlineAt: Date | null;
  now: Date;
  holidays?: HolidaySet;
}): CaseRisk | null {
  if (!isOpenStatus(params.status)) {
    return null;
  }

  if (params.deadlineAt && params.now.getTime() > params.deadlineAt.getTime()) {
    return 'OVERDUE';
  }

  if (params.internalGoalAt && params.now.getTime() > params.internalGoalAt.getTime()) {
    return 'GOAL_BREACHED';
  }

  if (params.internalGoalAt) {
    const holidays = params.holidays ?? new Set<string>();
    const total = businessDaysBetween(params.receivedAt, params.internalGoalAt, holidays);
    const elapsed = businessDaysBetween(params.receivedAt, params.now, holidays);
    if (total > 0 && elapsed / total >= 0.7) {
      return 'AT_RISK';
    }
  }

  return null;
}

export const listCasesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(160).optional(),
    status: z.enum(CASE_STATUSES).optional(),
    clientId: z.string().uuid().optional(),
    pqrTypeId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().optional(),
    classificationStatus: z.enum(['PENDING', 'CLASSIFIED']).optional(),
    risk: z.enum(CASE_RISKS).optional(),
    origin: z.enum(['EMAIL', 'MANUAL', 'MIGRATED']).optional(),
    sort: z.enum(['deadline', 'recent', 'oldest', 'activity']).optional(),
    unread: z
      .union([z.literal('true'), z.literal('false')])
      .transform((value) => value === 'true')
      .optional(),
    // Casos con correos entrantes más recientes que la última lectura del usuario.
    newEmails: z
      .union([z.literal('true'), z.literal('false')])
      .transform((value) => value === 'true')
      .optional(),
    // Rango de recepción (fechas AAAA-MM-DD inclusivas).
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    unassigned: z
      .union([z.literal('true'), z.literal('false')])
      .transform((value) => value === 'true')
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.from && value.to && value.from > value.to) {
      context.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'La fecha inicial no puede ser posterior a la final',
      });
    }
  });

export type ListCasesQuery = z.infer<typeof listCasesQuerySchema>;

export const assignCaseSchema = z.object({
  assigneeId: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
});

export type AssignCaseInput = z.infer<typeof assignCaseSchema>;

export const transitionCaseSchema = z
  .object({
    toStatus: z.enum(CASE_STATUSES),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((value, context) => {
    if (value.toStatus === 'REABIERTA' && (!value.note || value.note.length < 3)) {
      context.addIssue({
        code: 'custom',
        path: ['note'],
        message: 'Ingresa el motivo de la reapertura (mínimo 3 caracteres)',
      });
    }
  });

export type TransitionCaseInput = z.infer<typeof transitionCaseSchema>;

export const addCaseNoteSchema = z.object({
  body: z.string().trim().min(1).max(5000),
});

export type AddCaseNoteInput = z.infer<typeof addCaseNoteSchema>;

/**
 * Respuesta enviada por SMTP desde la plataforma (RF-18). El servidor guarda
 * un borrador, envía en el mismo hilo del correo original y registra el
 * resultado: SENT con el Message-ID del proveedor, o FAILED con el motivo.
 */
export const createCaseResponseSchema = z
  .object({
    // Al crear el borrador desde una plantilla (RF-19) el servidor genera el
    // asunto y el cuerpo desde la plantilla; sin plantilla se exigen ambos.
    templateId: z.string().uuid().optional(),
    subject: z.string().trim().min(3).max(500).optional(),
    bodyText: z.string().trim().min(1).max(20000).optional(),
    recipients: z.array(emailSchema).min(1).max(20),
    cc: z.array(emailSchema).max(20).optional(),
    // Adjuntos salientes: archivos del hilo del caso (ADR-020) o subidos
    // nuevos al servidor como blobs (ADR-024).
    attachments: z
      .array(
        z.union([
          z.object({
            emailId: z.string().uuid(),
            attachmentId: z.string().uuid(),
          }),
          z.object({
            storageKey: z.string().trim().min(1).max(512),
            filename: z.string().trim().min(1).max(255),
            contentType: z.string().trim().min(1).max(120),
          }),
        ]),
      )
      .max(10)
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.templateId) return;
    if (!value.bodyText) {
      context.addIssue({
        code: 'custom',
        path: ['bodyText'],
        message: 'Ingresa el texto de la respuesta o elige una plantilla',
      });
    }
  });

export type CreateCaseResponseInput = z.infer<typeof createCaseResponseSchema>;

export const classifyCaseSchema = z.object({
  clientId: z.string().uuid(),
  pqrTypeId: z.string().uuid(),
});

export type ClassifyCaseInput = z.infer<typeof classifyCaseSchema>;

/**
 * Resumen del hilo de correo de un caso (ADR-038). `newEmailCount` solo se
 * calcula para el usuario en sesión: correos entrantes con fecha efectiva
 * posterior a su última lectura (`case_reads.read_at`); sin lectura previa es
 * 0 porque la novedad la comunica `isUnread` («Nuevo»).
 */
export interface CaseThreadSummaryDto {
  /** Correos entrantes recibidos en el hilo. */
  emailCount: number;
  /** Respuestas enviadas por la plataforma (SMTP) en el hilo. */
  sentResponseCount: number;
  /** Total de mensajes del hilo (entrantes + respuestas enviadas). */
  messageCount: number;
  lastMessageAt: string | null;
  lastMessageDirection: 'INBOUND' | 'OUTBOUND' | null;
  newEmailCount: number;
}

export interface CaseDto {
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
  receivedAt: string;
  deadlineAt: string | null;
  internalGoalAt: string | null;
  closedAt: string | null;
  reopenedAt: string | null;
  risk: CaseRisk | null;
  /** No leído por el usuario en sesión (solo cuando hay contexto de usuario). */
  isUnread?: boolean;
  /** Actividad del hilo de correo (bandeja y detalle). */
  thread?: CaseThreadSummaryDto;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CaseEventDto {
  id: number;
  eventType: string;
  actorUserId: string | null;
  actorRole: Role | null;
  occurredAt: string;
  before: unknown;
  after: unknown;
  metadata: unknown;
}

export interface CaseNoteDto {
  id: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: string;
}

export interface CaseAssignmentDto {
  id: string;
  assigneeId: string;
  assigneeName: string | null;
  assignedById: string | null;
  reason: string | null;
  assignedAt: string;
  unassignedAt: string | null;
}

/**
 * Adjunto saliente resuelto al guardar el borrador: del hilo del caso
 * (`emailId`/`attachmentId`) o subido nuevo (`storageKey` de blob).
 */
export interface ResponseAttachmentRef {
  emailId: string | null;
  attachmentId: string | null;
  storageKey?: string;
  filename: string;
  contentType: string;
}

/** Resultado de subir un archivo nuevo para adjuntar a una respuesta. */
export interface ResponseUploadDto {
  storageKey: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface CaseResponseDto {
  id: string;
  authorId: string;
  authorName: string | null;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'SENT' | 'FAILED';
  subject: string;
  bodyText: string | null;
  recipients: string[];
  cc: string[];
  attachments: ResponseAttachmentRef[];
  sentAt: string | null;
  providerMessageId: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface CaseAttachmentDto {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface CaseEmailDto {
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
  sentAt: string | null;
  receivedAt: string | null;
  attachmentCount: number;
  attachments: CaseAttachmentDto[];
  /**
   * Correo entrante posterior a la lectura previa del usuario en sesión
   * (ADR-038). Solo se marca cuando existía una lectura anterior del caso.
   */
  isNew?: boolean;
}

export interface CaseEmailHtmlDto {
  html: string | null;
}

// Los HTML de correo guardados reemplazan imágenes embebidas (data:image) por
// URLs de este dominio reservado. El cliente las resuelve bajo demanda con los
// adjuntos autenticados del correo antes de renderizar el HTML saneado.
export const EMAIL_INLINE_ASSET_BASE_URL = 'https://assets.pqr.invalid';

export function emailInlineAssetUrl(attachmentId: string): string {
  return `${EMAIL_INLINE_ASSET_BASE_URL}/${attachmentId}`;
}

const EMAIL_INLINE_ASSET_PATTERN =
  /https:\/\/assets\.pqr\.invalid\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

export function findEmailInlineAssetIds(html: string): string[] {
  const ids = new Set<string>();
  for (const match of html.matchAll(EMAIL_INLINE_ASSET_PATTERN)) {
    const id = match[1];
    if (id) ids.add(id.toLowerCase());
  }
  return [...ids];
}

export function replaceEmailInlineAssetUrls(
  html: string,
  resolve: (attachmentId: string) => string | null,
): string {
  return html.replace(EMAIL_INLINE_ASSET_PATTERN, (match, attachmentId: string) => {
    return resolve(attachmentId.toLowerCase()) ?? match;
  });
}

/**
 * Campos etiquetados extraídos del correo que originó el caso (RF-03).
 * Formato Acuacar: póliza, nombre, documento/cédula, teléfono, dirección,
 * correo y descripción de la solicitud. `null` en un campo = no venía en el
 * correo; `missingFields` lista las claves vacías. El detalle es `null`
 * cuando el caso no tiene extracción (manual o correo sin campos).
 */
export const MAIL_FIELD_KEYS = [
  'poliza',
  'documento',
  'nombre',
  'correo',
  'direccion',
  'telefono',
  'descripcion',
] as const;

export type MailFieldKey = (typeof MAIL_FIELD_KEYS)[number];

export interface MailFieldsDto {
  poliza: string | null;
  documento: string | null;
  nombre: string | null;
  correo: string | null;
  direccion: string | null;
  telefono: string | null;
  descripcion: string | null;
  missingFields: MailFieldKey[];
}

export type StoredMailFields = Omit<MailFieldsDto, 'missingFields'>;

/** Claves de campos etiquetados vacías en una extracción (RF-03). */
export function missingMailFieldKeys(fields: StoredMailFields): MailFieldKey[] {
  return MAIL_FIELD_KEYS.filter((key) => {
    const value = fields[key];
    return value === null || value.trim() === '';
  });
}

/**
 * Sugerencia de clasificación automática (RF-07): cliente/tipo detectados por
 * señales explícitas del correo origen. Cualquiera puede ser `null` cuando no
 * hubo señal suficiente; `signals` describe las reglas que dispararon.
 */
export interface ClassificationSuggestionDto {
  clientCode: string | null;
  pqrTypeCode: string | null;
  signals: string[];
}

export interface CaseDetailDto extends CaseDto {
  classificationSuggestion: ClassificationSuggestionDto;
  events: CaseEventDto[];
  notes: CaseNoteDto[];
  assignments: CaseAssignmentDto[];
  responses: CaseResponseDto[];
  emails: CaseEmailDto[];
  mailFields: MailFieldsDto | null;
}

export interface AlertRunDto {
  scanned: number;
  created: number;
  skipped: number;
}

export interface AssignableUserDto {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}
