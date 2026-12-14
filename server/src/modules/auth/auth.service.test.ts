import type { LoginInput, Role } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import type { Clock } from '../../infra/clock.js';
import type { PasswordHasher } from '../../infra/security/password.js';
import type { AccessTokenPayload, TokenService } from '../../infra/security/tokens.js';
import type { AuditEventInput, AuditWriter } from '../audit/audit.types.js';
import type { UserRecord, UserRepository } from '../users/user.types.js';
import type {
  CreateRefreshTokenData,
  RefreshTokenRecord,
  RefreshTokenRepository,
} from './auth.types.js';
import { AuthService } from './auth.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const FIXED_NOW = new Date('2026-12-14T12:00:00.000Z');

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
  private readonly users = new Map<string, UserRecord>();
  loginRecordedFor: string | null = null;

  constructor(user: UserRecord) {
    this.users.set(user.id, user);
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    return [...this.users.values()].find((user) => user.email === email) ?? null;
  }

  async list(): Promise<{ items: UserRecord[]; total: number }> {
    const items = [...this.users.values()];
    return { items, total: items.length };
  }

  async create(): Promise<UserRecord> {
    throw new Error('No implementado en la prueba');
  }

  async update(): Promise<UserRecord | null> {
    return null;
  }

  async countActiveAdmins(): Promise<number> {
    return 1;
  }

  async recordLogin(userId: string, at: Date): Promise<void> {
    this.loginRecordedFor = userId;
    this.users.set(userId, { ...this.users.get(userId)!, lastLoginAt: at });
  }
}

class FakeRefreshTokens implements RefreshTokenRepository {
  readonly records = new Map<string, RefreshTokenRecord>();

  async create(data: CreateRefreshTokenData): Promise<void> {
    this.records.set(data.tokenHash, {
      id: `id-${data.tokenHash}`,
      userId: data.userId,
      tokenHash: data.tokenHash,
      expiresAt: data.expiresAt,
      revokedAt: null,
      replacedByTokenHash: null,
      createdAt: FIXED_NOW,
    });
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.records.get(tokenHash) ?? null;
  }

  async rotate(currentHash: string, next: CreateRefreshTokenData, now: Date): Promise<boolean> {
    const current = this.records.get(currentHash);
    if (!current || current.revokedAt) {
      return false;
    }

    this.records.set(currentHash, {
      ...current,
      revokedAt: now,
      replacedByTokenHash: next.tokenHash,
    });
    await this.create(next);
    return true;
  }

  async revoke(tokenHash: string, now: Date): Promise<void> {
    const current = this.records.get(tokenHash);
    if (current) {
      this.records.set(tokenHash, { ...current, revokedAt: now });
    }
  }

  async revokeAllForUser(): Promise<void> {
    // No se usa en estas pruebas.
  }
}

class FakePasswords implements PasswordHasher {
  async hash(password: string): Promise<string> {
    return `hashed:${password}`;
  }

  async verify(hash: string, password: string): Promise<boolean> {
    return hash === `hashed:${password}`;
  }
}

class FakeTokens implements TokenService {
  private counter = 0;
  private readonly verified: AccessTokenPayload = {
    userId: USER_ID,
    role: 'AUXILIAR',
    email: 'auxiliar@discol.test',
    tokenVersion: 0,
  };

  async signAccessToken(input: {
    id: string;
    role: Role;
    email: string;
    tokenVersion: number;
  }): Promise<string> {
    return `access:${input.id}:${input.tokenVersion}:${input.role}`;
  }

  async verifyAccessToken(): Promise<AccessTokenPayload> {
    return this.verified;
  }

  createRefreshToken(): { token: string; hash: string } {
    this.counter += 1;
    const token = `refresh-${this.counter}`;
    return { token, hash: `hash:${token}` };
  }

  hashRefreshToken(token: string): string {
    return `hash:${token}`;
  }
}

class FakeAudit implements AuditWriter {
  readonly events: AuditEventInput[] = [];

  async record(event: AuditEventInput): Promise<void> {
    this.events.push(event);
  }
}

const fixedClock: Clock = { now: () => FIXED_NOW };

function makeService(user = makeUser()) {
  const users = new FakeUsers(user);
  const refreshTokens = new FakeRefreshTokens();
  const audit = new FakeAudit();
  const tokens = new FakeTokens();
  const service = new AuthService({
    users,
    refreshTokens,
    passwords: new FakePasswords(),
    tokens,
    audit,
    clock: fixedClock,
    refreshTokenTtlDays: 7,
  });

  return { service, users, refreshTokens, audit, tokens };
}

const validLogin: LoginInput = {
  email: 'auxiliar@discol.test',
  password: 'correct-password',
};

describe('AuthService', () => {
  it('logs in an active user and returns permissions', async () => {
    const { service, users, refreshTokens, audit } = makeService();

    const session = await service.login(validLogin, {
      ip: '127.0.0.1',
      userAgent: 'vitest',
      requestId: 'req-1',
    });

    expect(session.accessToken).toContain(USER_ID);
    expect(session.refreshToken).toBe('refresh-1');
    expect(session.user.email).toBe('auxiliar@discol.test');
    expect(session.user.permissions).toContain('cases:reply');
    expect(users.loginRecordedFor).toBe(USER_ID);
    expect(refreshTokens.records.size).toBe(1);
    expect(audit.events.at(-1)?.action).toBe('AUTH_LOGIN_SUCCEEDED');
  });

  it('rejects an unknown or inactive user with the same message', async () => {
    const { service } = makeService(makeUser({ active: false }));

    await expect(service.login(validLogin, {})).rejects.toMatchObject({
      code: 'AUTH_INVALID_CREDENTIALS',
      status: 401,
    });
  });

  it('rejects a wrong password and audits the attempt', async () => {
    const { service, audit } = makeService();

    await expect(
      service.login({ ...validLogin, password: 'wrong-password-123' }, {}),
    ).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });

    expect(audit.events.at(-1)?.action).toBe('AUTH_LOGIN_FAILED');
  });

  it('rotates the refresh token and issues a new access token', async () => {
    const { service, refreshTokens } = makeService();
    const session = await service.login(validLogin, {});

    const refreshed = await service.refresh(session.refreshToken, {});

    expect(refreshed.accessToken).toContain(USER_ID);
    expect(refreshed.refreshToken).not.toBe(session.refreshToken);
    expect(refreshTokens.records.get('hash:refresh-1')?.revokedAt).toEqual(FIXED_NOW);
    expect(refreshTokens.records.get('hash:refresh-2')?.revokedAt).toBeNull();
  });

  it('rejects a rotated refresh token', async () => {
    const { service } = makeService();
    const session = await service.login(validLogin, {});
    await service.refresh(session.refreshToken, {});

    await expect(service.refresh(session.refreshToken, {})).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      status: 401,
    });
  });

  it('authenticates a valid access token', async () => {
    const { service } = makeService();

    const principal = await service.authenticate('valid-token');

    expect(principal.user.id).toBe(USER_ID);
  });

  it('rejects an access token for a stale token version', async () => {
    const { service, tokens } = makeService();
    const valid = await tokens.verifyAccessToken('token');
    tokens.verifyAccessToken = async () => ({ ...valid, tokenVersion: 99 });

    await expect(service.authenticate('stale-token')).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
    });
  });

  it('revokes a refresh token on logout', async () => {
    const { service, refreshTokens } = makeService();
    const session = await service.login(validLogin, {});

    await service.logout(session.refreshToken);

    expect(refreshTokens.records.get('hash:refresh-1')?.revokedAt).toEqual(FIXED_NOW);
  });
});
