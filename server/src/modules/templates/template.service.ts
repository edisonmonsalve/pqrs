import { randomUUID } from 'node:crypto';
import {
  findUnknownTemplateVariables,
  type AuthUser,
  type CreateResponseTemplateInput,
  type ResponseTemplateDto,
  type UpdateResponseTemplateInput,
} from '@pqr/shared';
import { notFound, validationError } from '../../infra/http/errors.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import type {
  ResponseTemplateRecord,
  TemplateRepository,
  UpdateResponseTemplateData,
} from './template.types.js';

export interface TemplateServiceDeps {
  templates: TemplateRepository;
  audit: AuditWriter;
}

function toTemplateDto(record: ResponseTemplateRecord): ResponseTemplateDto {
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

function assertKnownVariables(subject: string, body: string): void {
  const unknown = [
    ...new Set([...findUnknownTemplateVariables(subject), ...findUnknownTemplateVariables(body)]),
  ];
  if (unknown.length > 0) {
    throw validationError(
      `Variables no soportadas en la plantilla: ${unknown.map((key) => `{{${key}}}`).join(', ')}`,
    );
  }
}

export class TemplateService {
  private readonly templates: TemplateRepository;
  private readonly audit: AuditWriter;

  constructor(deps: TemplateServiceDeps) {
    this.templates = deps.templates;
    this.audit = deps.audit;
  }

  async list(): Promise<ResponseTemplateDto[]> {
    const records = await this.templates.list();
    return records.map(toTemplateDto);
  }

  private async ensureScopeExists(
    clientId: string | null,
    pqrTypeId: string | null,
  ): Promise<void> {
    if (clientId !== null) {
      const client = await this.templates.findClientById(clientId);
      if (!client) {
        throw notFound('Cliente no encontrado');
      }
    }
    if (pqrTypeId !== null) {
      const pqrType = await this.templates.findPqrTypeById(pqrTypeId);
      if (!pqrType) {
        throw notFound('Tipo de PQR no encontrado');
      }
    }
  }

  async create(
    input: CreateResponseTemplateInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ResponseTemplateDto> {
    assertKnownVariables(input.subject, input.body);
    const clientId = input.clientId ?? null;
    const pqrTypeId = input.pqrTypeId ?? null;
    await this.ensureScopeExists(clientId, pqrTypeId);

    const created = await this.templates.create({
      id: randomUUID(),
      clientId,
      pqrTypeId,
      name: input.name,
      subject: input.subject,
      body: input.body,
      active: input.active ?? true,
    });
    const dto = toTemplateDto(created);

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'RESPONSE_TEMPLATE_CREATED',
      entityType: 'response_template',
      entityId: dto.id,
      after: dto,
      ...context,
    });

    return dto;
  }

  async update(
    id: string,
    input: UpdateResponseTemplateInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<ResponseTemplateDto> {
    const current = await this.templates.findById(id);
    if (!current) {
      throw notFound('Plantilla de respuesta no encontrada');
    }

    const nextSubject = input.subject ?? current.subject;
    const nextBody = input.body ?? current.body;
    assertKnownVariables(nextSubject, nextBody);

    const nextClientId = input.clientId !== undefined ? input.clientId : current.clientId;
    const nextPqrTypeId = input.pqrTypeId !== undefined ? input.pqrTypeId : current.pqrTypeId;
    await this.ensureScopeExists(nextClientId, nextPqrTypeId);

    const data: UpdateResponseTemplateData = {
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
      ...(input.pqrTypeId !== undefined ? { pqrTypeId: input.pqrTypeId } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.subject !== undefined ? { subject: input.subject } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };

    const updated = await this.templates.update(id, data);
    if (!updated) {
      throw notFound('Plantilla de respuesta no encontrada');
    }

    const before = toTemplateDto(current);
    const after = toTemplateDto(updated);
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'RESPONSE_TEMPLATE_UPDATED',
      entityType: 'response_template',
      entityId: after.id,
      before,
      after,
      ...context,
    });

    return after;
  }
}
