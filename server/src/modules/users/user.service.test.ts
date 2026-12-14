import type { AuthUser } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import type { PasswordHasher } from '../../infra/security/password.js';
import type { AuditEventInput, AuditWriter } from '../audit/audit.types.js';
import type {
  CreateUserData,
  ListUsersParams,
  ListUsersResult,
  UpdateUserData,
  UserRecord,
  UserRepository,
} from './user.types.js';
import { UserService } from './user.service.js';

const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '11111111-1111-4111-8111-111111111111';

const actor: AuthUser = {
  id: ADMIN_ID,
  email: 'admin@discol.test',
  fullName: 'Administrador',
  role: 'ADMINISTRADOR',
  active: true,
  permissions: [],
};

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: USER_ID,
    email: 'auxiliar@discol.test',
    passwordHash: 'hashed:correct-password',
    fullName: 'Auxiliar de prueba',
    role: 'AUXILIAR',
    active: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

class FakeUsers implements UserRepository {
  readonly users = new Map<string, UserRecord>();
  activeAdmins = 2;

  constructor(users: UserRecord[]) {
    for (const user of users) {
      this.users.set(user.id, user);
    }
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    return [...this.users.values()].find((user) => user.email === email) ?? null;
  }

  async list(params: ListUsersParams): Promise<ListUsersResult> {
    const items = [...this.users.values()].slice(0, params.pageSize);
    return { items, total: items.length };
  }

  async create(data: CreateUserData): Promise<UserRecord> {
    const user = makeUser({
      id: data.id,
      email: data.email,
      passwordHash: data.passwordHash,
      fullName: data.fullName,
      role: data.role,
      active: data.active,
    });
    this.users.set(user.id, user);
    return user;
  }

  async update(id: string, data: UpdateUserData): Promise<UserRecord | null> {
    const current = this.users.get(id);
    if (!current) {
      return null;
    }
    const updated = { ...current, ...data };
    this.users.set(id, updated);
    return updated;
  }

  async countActiveAdmins(): Promise<number> {
    return this.activeAdmins;
  }

  async recordLogin(): Promise<void> {
    // No se usa en estas pruebas.
  }
}

class FakePasswords implements PasswordHasher {
  async hash(password: string): Promise<string> {
    return `hashed:${password}`;
  }

  async verify(): Promise<boolean> {
    return true;
  }
}

class FakeAudit implements AuditWriter {
  readonly events: AuditEventInput[] = [];

  async record(event: AuditEventInput): Promise<void> {
    this.events.push(event);
  }
}

function makeService(users: UserRecord[], activeAdmins = 2) {
  const repository = new FakeUsers(users);
  repository.activeAdmins = activeAdmins;
  const audit = new FakeAudit();
  const service = new UserService({
    users: repository,
    passwords: new FakePasswords(),
    audit,
  });

  return { service, repository, audit };
}

describe('UserService', () => {
  it('creates a user with a hashed password and audits it', async () => {
    const { service, repository, audit } = makeService([makeUser()]);
    repository.users.clear();

    const user = await service.create(
      {
        email: 'nuevo@discol.test',
        fullName: 'Nuevo Usuario',
        role: 'AUXILIAR',
        temporaryPassword: 'temporary-password',
      },
      actor,
      { requestId: 'req-1' },
    );

    expect(user.email).toBe('nuevo@discol.test');
    expect(user.role).toBe('AUXILIAR');
    expect(repository.users.get(user.id)?.passwordHash).toBe('hashed:temporary-password');
    expect(audit.events.at(-1)?.action).toBe('USER_CREATED');
  });

  it('rejects a duplicate email', async () => {
    const { service } = makeService([makeUser()]);

    await expect(
      service.create(
        {
          email: 'auxiliar@discol.test',
          fullName: 'Duplicado',
          role: 'AUXILIAR',
          temporaryPassword: 'temporary-password',
        },
        actor,
        {},
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('does not allow an administrator to deactivate their own account', async () => {
    const admin = makeUser({
      id: ADMIN_ID,
      email: 'admin@discol.test',
      role: 'ADMINISTRADOR',
    });
    const { service } = makeService([admin]);

    await expect(service.update(ADMIN_ID, { active: false }, actor, {})).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('does not allow removing the last active administrator', async () => {
    const otherAdmin = makeUser({
      id: OTHER_ADMIN_ID,
      email: 'otro-admin@discol.test',
      role: 'ADMINISTRADOR',
    });
    const { service } = makeService([otherAdmin], 0);

    await expect(
      service.update(OTHER_ADMIN_ID, { role: 'AUXILIAR' }, actor, {}),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Debe existir al menos un administrador activo',
    });
  });

  it('increments the token version when role or active status changes', async () => {
    const user = makeUser();
    const { service, repository } = makeService([user]);

    const updated = await service.update(USER_ID, { role: 'COORDINADOR' }, actor, {});

    expect(updated.role).toBe('COORDINADOR');
    expect(repository.users.get(USER_ID)?.tokenVersion).toBe(1);
  });

  it('lists users with pagination metadata', async () => {
    const { service } = makeService([makeUser()]);

    const result = await service.list({ page: 1, pageSize: 20 });

    expect(result.total).toBe(1);
    expect(result.items[0]?.email).toBe('auxiliar@discol.test');
  });
});
