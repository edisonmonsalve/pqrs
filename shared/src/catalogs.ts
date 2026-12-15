import { z } from 'zod';
import type { Permission } from './roles.js';

// Contratos de administración de catálogos y términos (RF-12): clientes,
// tipos de PQR, reglas de plazo (SLA) y festivos. Los datos se parametrizan
// desde la interfaz sin cambios de código; las decisiones de negocio sobre
// los valores oficiales siguen pendientes de Discol/Jurídico.

export const CATALOG_PERMISSIONS = [
  'admin:clients',
  'admin:types',
  'admin:sla',
  'admin:holidays',
  'admin:templates',
  'admin:classification',
] as const satisfies readonly Permission[];

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'La fecha no es válida');

function normalizedCodeSchema(min: number, max: number) {
  return z
    .string()
    .trim()
    .min(min)
    .max(max)
    .transform((value) => value.toUpperCase());
}

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------

export const createClientSchema = z.object({
  name: z.string().trim().min(3).max(120),
  code: normalizedCodeSchema(2, 12),
  radicadoFormat: z.string().trim().min(1).max(64).optional(),
});

export type CreateClientInput = z.infer<typeof createClientSchema>;

export const updateClientSchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    code: normalizedCodeSchema(2, 12).optional(),
    radicadoFormat: z.string().trim().min(1).max(64).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export type UpdateClientInput = z.infer<typeof updateClientSchema>;

export interface ClientDto {
  id: string;
  name: string;
  code: string;
  radicadoFormat: string;
  active: boolean;
}

// ---------------------------------------------------------------------------
// Tipos de PQR
// ---------------------------------------------------------------------------

export const createPqrTypeSchema = z.object({
  code: normalizedCodeSchema(2, 32),
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
});

export type CreatePqrTypeInput = z.infer<typeof createPqrTypeSchema>;

export const updatePqrTypeSchema = z
  .object({
    code: normalizedCodeSchema(2, 32).optional(),
    name: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export type UpdatePqrTypeInput = z.infer<typeof updatePqrTypeSchema>;

export interface PqrTypeDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  active: boolean;
}

// ---------------------------------------------------------------------------
// Plazos / reglas SLA por cliente y tipo, con vigencia por fecha de inicio
// ---------------------------------------------------------------------------

export const createSlaRuleSchema = z
  .object({
    clientId: z.string().uuid(),
    pqrTypeId: z.string().uuid(),
    businessDays: z.number().int().min(1).max(365),
    internalGoalDays: z.number().int().min(0).max(364).default(2),
    validFrom: calendarDateSchema,
    validTo: calendarDateSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    if (value.internalGoalDays >= value.businessDays) {
      context.addIssue({
        code: 'custom',
        path: ['internalGoalDays'],
        message: 'La meta interna debe ser menor que el plazo legal en días hábiles',
      });
    }

    if (value.validTo && value.validTo < value.validFrom) {
      context.addIssue({
        code: 'custom',
        path: ['validTo'],
        message: 'La vigencia no puede terminar antes de iniciar',
      });
    }
  });

export type CreateSlaRuleInput = z.infer<typeof createSlaRuleSchema>;

export const updateSlaRuleSchema = z
  .object({
    businessDays: z.number().int().min(1).max(365).optional(),
    internalGoalDays: z.number().int().min(0).max(364).optional(),
    validFrom: calendarDateSchema.optional(),
    validTo: calendarDateSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export type UpdateSlaRuleInput = z.infer<typeof updateSlaRuleSchema>;

export interface SlaRuleDto {
  id: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  pqrTypeId: string;
  pqrTypeName: string;
  pqrTypeCode: string;
  businessDays: number;
  internalGoalDays: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Festivos (calendario editable por fecha)
// ---------------------------------------------------------------------------

export const listHolidaysQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type ListHolidaysQuery = z.infer<typeof listHolidaysQuerySchema>;

export const createHolidaySchema = z.object({
  date: calendarDateSchema,
  name: z.string().trim().min(3).max(120),
});

export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;

export const updateHolidaySchema = z.object({
  name: z.string().trim().min(3).max(120),
});

export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;

export const importHolidaysSchema = z
  .object({
    year: z.number().int().min(2000).max(2100),
    holidays: z
      .array(
        z.object({
          date: calendarDateSchema,
          name: z.string().trim().min(3).max(120),
        }),
      )
      .min(1)
      .max(100),
  })
  .superRefine((value, context) => {
    const seen = new Set<string>();

    value.holidays.forEach((holiday, index) => {
      if (!holiday.date.startsWith(`${value.year}-`)) {
        context.addIssue({
          code: 'custom',
          path: ['holidays', index, 'date'],
          message: `La fecha debe pertenecer al año ${value.year}`,
        });
      }

      if (seen.has(holiday.date)) {
        context.addIssue({
          code: 'custom',
          path: ['holidays', index, 'date'],
          message: 'La fecha está repetida en la importación',
        });
      }

      seen.add(holiday.date);
    });
  });

export type ImportHolidaysInput = z.infer<typeof importHolidaysSchema>;

export interface ImportHolidaysResultDto {
  year: number;
  created: number;
  updated: number;
  total: number;
}

export interface HolidayDto {
  date: string;
  name: string;
  year: number;
  createdAt: string;
}
