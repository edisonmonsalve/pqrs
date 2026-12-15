import { z } from 'zod';
import type { ClassificationSuggestionDto } from './cases.js';

// Parámetros de la clasificación automática (RF-07) editables desde la
// interfaz (Administración → Catálogos → Clasificación automática, ADR-019).
// Se guardan en `settings` con la clave `classification_params`; estos
// valores por defecto reproducen las reglas originales calibradas con el
// corpus histórico local.

const codeSchema = z
  .string()
  .trim()
  .min(2)
  .max(12)
  .transform((value) => value.toUpperCase());

const brandTokenSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .transform((value) => value.toLowerCase());

const domainSchema = z
  .string()
  .trim()
  .min(4)
  .max(253)
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, 'Ingresa un dominio válido (ej. acuacar.com)')
  .transform((value) => value.toLowerCase());

const wordSchema = z.string().trim().min(2).max(60);

export const classificationParamsSchema = z.object({
  clientMinScore: z.number().int().min(1).max(20),
  typeMinScore: z.number().int().min(1).max(20),
  weights: z.object({
    domain: z.number().int().min(0).max(20),
    form: z.number().int().min(0).max(20),
    mailbox: z.number().int().min(0).max(20),
    mentionCap: z.number().int().min(0).max(20),
  }),
  formSignalEnabled: z.boolean(),
  // Asignación automática por menor carga tras clasificar (ADR-025).
  autoAssignEnabled: z.boolean().default(true),
  // Cierre automático del caso al enviar la respuesta con éxito (ADR-026, RF-22).
  autoCloseOnSend: z.boolean().default(true),
  brands: z
    .array(
      z.object({
        code: codeSchema,
        brand: brandTokenSchema,
        domains: z.array(domainSchema).max(10),
      }),
    )
    .min(1)
    .max(10),
  types: z
    .array(
      z.object({
        code: codeSchema,
        strong: z.array(wordSchema).max(40),
        medium: z.array(wordSchema).max(40),
      }),
    )
    .min(1)
    .max(10),
});

export type ClassificationParams = z.infer<typeof classificationParamsSchema>;

export const DEFAULT_CLASSIFICATION_PARAMS: ClassificationParams = {
  clientMinScore: 4,
  typeMinScore: 3,
  weights: { domain: 4, form: 4, mailbox: 3, mentionCap: 4 },
  formSignalEnabled: true,
  autoAssignEnabled: true,
  autoCloseOnSend: true,
  brands: [
    { code: 'ACU', brand: 'acuacar', domains: ['acuacar.com'] },
    { code: 'SUR', brand: 'surtigas', domains: ['surtigas.com', 'surtigas.co'] },
  ],
  types: [
    { code: 'PET', strong: ['peticion'], medium: ['solicito'] },
    {
      code: 'QUE',
      strong: ['queja', 'quejas', 'inconformidad'],
      medium: ['mal servicio', 'mala atencion', 'pesimo servicio'],
    },
    {
      code: 'REC',
      strong: ['reclamo', 'reclamar'],
      medium: ['cobro', 'me cobraron', 'cobro indebido'],
    },
    { code: 'SUG', strong: ['sugerencia', 'sugiero'], medium: ['recomiendo', 'propuesta'] },
    {
      code: 'DEN',
      strong: ['denuncia', 'denuncio', 'corrupcion', 'irregularidad', 'fraude'],
      medium: [],
    },
  ],
};

export const classificationPreviewSchema = z.object({
  params: classificationParamsSchema,
  sample: z.object({
    subject: z.string().max(500).default(''),
    bodyText: z.string().max(20000).default(''),
    fromEmail: z.string().max(254).default(''),
    hasPolicyForm: z.boolean().default(false),
  }),
});

export type ClassificationPreviewInput = z.infer<typeof classificationPreviewSchema>;

export type ClassificationPreviewResult = ClassificationSuggestionDto;
