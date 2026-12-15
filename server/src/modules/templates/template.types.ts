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

export interface CreateResponseTemplateData {
  id: string;
  clientId: string | null;
  pqrTypeId: string | null;
  name: string;
  subject: string;
  body: string;
  active: boolean;
}

export interface UpdateResponseTemplateData {
  clientId?: string | null;
  pqrTypeId?: string | null;
  name?: string;
  subject?: string;
  body?: string;
  active?: boolean;
}

export interface TemplateRepository {
  findClientById(id: string): Promise<{ id: string } | null>;
  findPqrTypeById(id: string): Promise<{ id: string } | null>;
  list(): Promise<ResponseTemplateRecord[]>;
  findById(id: string): Promise<ResponseTemplateRecord | null>;
  create(data: CreateResponseTemplateData): Promise<ResponseTemplateRecord>;
  update(id: string, data: UpdateResponseTemplateData): Promise<ResponseTemplateRecord | null>;
}
