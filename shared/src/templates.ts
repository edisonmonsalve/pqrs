import { z } from 'zod';

// Contratos de plantillas de respuesta por tipo (RF-19). Una plantilla es un
// texto de asunto y cuerpo (plano) con variables entre {{ }} que se reemplazan
// con los datos del caso al crear el borrador de respuesta. Los textos
// oficiales los define Discol/Jurídico; aquí solo se parametriza el mecanismo.

export const RESPONSE_TEMPLATE_VARIABLES = [
  { key: 'radicado', label: '{{radicado}}', description: 'Radicado del caso' },
  {
    key: 'nombre',
    label: '{{nombre}}',
    description: 'Nombre del peticionario (o su correo si no hay nombre)',
  },
  { key: 'correo', label: '{{correo}}', description: 'Correo del peticionario' },
  { key: 'cliente', label: '{{cliente}}', description: 'Nombre del cliente' },
  { key: 'tipo', label: '{{tipo}}', description: 'Tipo de PQR' },
  { key: 'asunto', label: '{{asunto}}', description: 'Asunto original del caso' },
  { key: 'fecha', label: '{{fecha}}', description: 'Fecha de recepción (AAAA-MM-DD)' },
  {
    key: 'fechaLimite',
    label: '{{fechaLimite}}',
    description: 'Fecha límite legal (AAAA-MM-DD), si el caso ya la tiene',
  },
  {
    key: 'poliza',
    label: '{{poliza}}',
    description: 'Póliza extraída del correo (RF-03), si venía etiquetada',
  },
  {
    key: 'documento',
    label: '{{documento}}',
    description: 'Documento/cédula extraído del correo (RF-03)',
  },
  {
    key: 'telefono',
    label: '{{telefono}}',
    description: 'Teléfono extraído del correo (RF-03)',
  },
  {
    key: 'direccion',
    label: '{{direccion}}',
    description: 'Dirección extraída del correo (RF-03)',
  },
] as const;

export type ResponseTemplateVariableKey = (typeof RESPONSE_TEMPLATE_VARIABLES)[number]['key'];

export interface ResponseTemplateVariables {
  radicado: string;
  nombre: string;
  correo: string;
  cliente: string;
  tipo: string;
  asunto: string;
  fecha: string;
  fechaLimite: string;
  poliza: string;
  documento: string;
  telefono: string;
  direccion: string;
}

const KNOWN_VARIABLES = new Set<string>(
  RESPONSE_TEMPLATE_VARIABLES.map((variable) => variable.key),
);

const TEMPLATE_VARIABLE_PATTERN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** Variables entre {{ }} que no están soportadas (para validar al guardar). */
export function findUnknownTemplateVariables(text: string): string[] {
  const unknown = new Set<string>();
  for (const match of text.matchAll(TEMPLATE_VARIABLE_PATTERN)) {
    const key = match[1];
    if (key && !KNOWN_VARIABLES.has(key)) {
      unknown.add(key);
    }
  }
  return [...unknown];
}

/**
 * Reemplaza las variables conocidas por los datos del caso. Las variables
 * desconocidas se conservan tal cual para que el autor note el error; al
 * guardar una plantilla se rechazan con findUnknownTemplateVariables.
 */
export function renderResponseTemplateText(
  text: string,
  variables: ResponseTemplateVariables,
): string {
  return text.replace(TEMPLATE_VARIABLE_PATTERN, (match, key: string) => {
    if (!KNOWN_VARIABLES.has(key)) {
      return match;
    }
    return variables[key as ResponseTemplateVariableKey] ?? '';
  });
}

function validateTemplateText(
  value: { subject: string; body: string },
  context: z.RefinementCtx,
): void {
  const unknown = [
    ...new Set([
      ...findUnknownTemplateVariables(value.subject),
      ...findUnknownTemplateVariables(value.body),
    ]),
  ];
  if (unknown.length > 0) {
    context.addIssue({
      code: 'custom',
      path: ['body'],
      message: `Variables no soportadas: ${unknown.map((key) => `{{${key}}}`).join(', ')}`,
    });
  }
}

export const createResponseTemplateSchema = z
  .object({
    clientId: z.string().uuid().nullable().optional(),
    pqrTypeId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(3).max(160),
    subject: z.string().trim().min(3).max(500),
    body: z.string().trim().min(1).max(20000),
    active: z.boolean().optional(),
  })
  .superRefine(validateTemplateText);

export type CreateResponseTemplateInput = z.infer<typeof createResponseTemplateSchema>;

export const updateResponseTemplateSchema = z
  .object({
    clientId: z.string().uuid().nullable().optional(),
    pqrTypeId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(3).max(160).optional(),
    subject: z.string().trim().min(3).max(500).optional(),
    body: z.string().trim().min(1).max(20000).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  })
  .superRefine((value, context) => {
    validateTemplateText({ subject: value.subject ?? '', body: value.body ?? '' }, context);
  });

export type UpdateResponseTemplateInput = z.infer<typeof updateResponseTemplateSchema>;

export interface ResponseTemplateDto {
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
  createdAt: string;
  updatedAt: string;
}
