import { z } from 'zod';
import { emailSchema, passwordSchema } from './auth.js';
import { ROLES } from './roles.js';

export const createUserSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(3).max(160),
  role: z.enum(ROLES),
  temporaryPassword: passwordSchema,
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    fullName: z.string().trim().min(3).max(160).optional(),
    role: z.enum(ROLES).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(160).optional(),
  sortBy: z.enum(['name', 'createdAt', 'lastLoginAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const userDtoSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string(),
  role: z.enum(ROLES),
  active: z.boolean(),
  lastLoginAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type UserDto = z.infer<typeof userDtoSchema>;
