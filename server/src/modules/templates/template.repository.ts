import { asc, eq } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import { clients, pqrTypes, responseTemplates } from '../../infra/db/schema.js';
import type {
  CreateResponseTemplateData,
  ResponseTemplateRecord,
  TemplateRepository,
  UpdateResponseTemplateData,
} from './template.types.js';

const templateSelection = {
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

export class DrizzleTemplateRepository implements TemplateRepository {
  constructor(private readonly db: Database) {}

  async findClientById(id: string): Promise<{ id: string } | null> {
    const rows = await this.db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findPqrTypeById(id: string): Promise<{ id: string } | null> {
    const rows = await this.db
      .select({ id: pqrTypes.id })
      .from(pqrTypes)
      .where(eq(pqrTypes.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async list(): Promise<ResponseTemplateRecord[]> {
    return this.db
      .select(templateSelection)
      .from(responseTemplates)
      .leftJoin(clients, eq(responseTemplates.clientId, clients.id))
      .leftJoin(pqrTypes, eq(responseTemplates.pqrTypeId, pqrTypes.id))
      .orderBy(asc(responseTemplates.name));
  }

  async findById(id: string): Promise<ResponseTemplateRecord | null> {
    const rows = await this.db
      .select(templateSelection)
      .from(responseTemplates)
      .leftJoin(clients, eq(responseTemplates.clientId, clients.id))
      .leftJoin(pqrTypes, eq(responseTemplates.pqrTypeId, pqrTypes.id))
      .where(eq(responseTemplates.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async create(data: CreateResponseTemplateData): Promise<ResponseTemplateRecord> {
    await this.db.insert(responseTemplates).values({
      id: data.id,
      clientId: data.clientId,
      pqrTypeId: data.pqrTypeId,
      name: data.name,
      subject: data.subject,
      body: data.body,
      active: data.active,
    });
    const created = await this.findById(data.id);
    if (!created) {
      throw new Error('No se pudo recuperar la plantilla recién creada');
    }
    return created;
  }

  async update(
    id: string,
    data: UpdateResponseTemplateData,
  ): Promise<ResponseTemplateRecord | null> {
    const patch: Partial<typeof responseTemplates.$inferInsert> = {};
    if (data.clientId !== undefined) patch.clientId = data.clientId;
    if (data.pqrTypeId !== undefined) patch.pqrTypeId = data.pqrTypeId;
    if (data.name !== undefined) patch.name = data.name;
    if (data.subject !== undefined) patch.subject = data.subject;
    if (data.body !== undefined) patch.body = data.body;
    if (data.active !== undefined) patch.active = data.active;

    if (Object.keys(patch).length > 0) {
      await this.db.update(responseTemplates).set(patch).where(eq(responseTemplates.id, id));
    }

    return this.findById(id);
  }
}
