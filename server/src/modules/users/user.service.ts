import { randomUUID } from 'node:crypto';
import type {
  AuthUser,
  CreateUserInput,
  ListUsersQuery,
  UpdateUserInput,
  UserDto,
} from '@pqr/shared';
import type { PasswordHasher } from '../../infra/security/password.js';
import { isDuplicateEntryError } from '../../infra/db/errors.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import { conflict, notFound } from '../../infra/http/errors.js';
import type { UserRecord, UserRepository } from './user.types.js';

export interface UserServiceDeps {
  users: UserRepository;
  passwords: PasswordHasher;
  audit: AuditWriter;
}

function toUserDto(user: UserRecord): UserDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    active: user.active,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function toAuditUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    active: user.active,
  };
}

export class UserService {
  private readonly users: UserRepository;
  private readonly passwords: PasswordHasher;
  private readonly audit: AuditWriter;

  constructor(deps: UserServiceDeps) {
    this.users = deps.users;
    this.passwords = deps.passwords;
    this.audit = deps.audit;
  }

  async list(query: ListUsersQuery): Promise<{ items: UserDto[]; total: number }> {
    const result = await this.users.list({
      page: query.page,
      pageSize: query.pageSize,
      ...(query.search ? { search: query.search } : {}),
      ...(query.sortBy ? { sortBy: query.sortBy } : {}),
      ...(query.order ? { order: query.order } : {}),
    });

    return { items: result.items.map(toUserDto), total: result.total };
  }

  async create(input: CreateUserInput, actor: AuthUser, context: AuditContext): Promise<UserDto> {
    const existing = await this.users.findByEmail(input.email);
    if (existing) {
      throw conflict('Ya existe un usuario con ese correo electrónico');
    }

    const passwordHash = await this.passwords.hash(input.temporaryPassword);
    let created: UserRecord;

    try {
      created = await this.users.create({
        id: randomUUID(),
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        role: input.role,
        active: true,
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw conflict('Ya existe un usuario con ese correo electrónico');
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: created.id,
      after: toAuditUser(created),
      ...context,
    });

    return toUserDto(created);
  }

  async update(
    id: string,
    input: UpdateUserInput,
    actor: AuthUser,
    context: AuditContext,
  ): Promise<UserDto> {
    const target = await this.users.findById(id);
    if (!target) {
      throw notFound('Usuario no encontrado');
    }

    const nextRole = input.role ?? target.role;
    const nextActive = input.active ?? target.active;

    if (target.id === actor.id && !nextActive) {
      throw conflict('No puedes desactivar tu propia cuenta');
    }

    if (target.id === actor.id && nextRole !== 'ADMINISTRADOR') {
      throw conflict('No puedes quitarte tu propio rol de administrador');
    }

    const removesActiveAdmin =
      target.role === 'ADMINISTRADOR' &&
      target.active &&
      (nextRole !== 'ADMINISTRADOR' || !nextActive);

    if (removesActiveAdmin) {
      const otherActiveAdmins = await this.users.countActiveAdmins(target.id);
      if (otherActiveAdmins === 0) {
        throw conflict('Debe existir al menos un administrador activo');
      }
    }

    const securityChanged = nextRole !== target.role || nextActive !== target.active;

    const updated = await this.users.update(id, {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(securityChanged ? { tokenVersion: target.tokenVersion + 1 } : {}),
    });

    if (!updated) {
      throw notFound('Usuario no encontrado');
    }

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: updated.id,
      before: toAuditUser(target),
      after: toAuditUser(updated),
      ...context,
    });

    return toUserDto(updated);
  }
}
