import { permissionsFor, type AuthUser, type LoginInput } from '@pqr/shared';
import type { Clock } from '../../infra/clock.js';
import { invalidCredentials, unauthorized } from '../../infra/http/errors.js';
import type { PasswordHasher } from '../../infra/security/password.js';
import type { TokenService } from '../../infra/security/tokens.js';
import type { AuditContext, AuditWriter } from '../audit/audit.types.js';
import type { UserRecord, UserRepository } from '../users/user.types.js';
import type {
  AuthPrincipal,
  CreateRefreshTokenData,
  RefreshTokenRepository,
} from './auth.types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AuthServiceDeps {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  passwords: PasswordHasher;
  tokens: TokenService;
  audit: AuditWriter;
  clock: Clock;
  refreshTokenTtlDays: number;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

function toAuthUser(user: UserRecord): AuthUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    active: user.active,
    permissions: [...permissionsFor(user.role)],
  };
}

export class AuthService {
  private readonly users: UserRepository;
  private readonly refreshTokens: RefreshTokenRepository;
  private readonly passwords: PasswordHasher;
  private readonly tokens: TokenService;
  private readonly audit: AuditWriter;
  private readonly clock: Clock;
  private readonly refreshTokenTtlDays: number;

  constructor(deps: AuthServiceDeps) {
    this.users = deps.users;
    this.refreshTokens = deps.refreshTokens;
    this.passwords = deps.passwords;
    this.tokens = deps.tokens;
    this.audit = deps.audit;
    this.clock = deps.clock;
    this.refreshTokenTtlDays = deps.refreshTokenTtlDays;
  }

  async login(input: LoginInput, context: AuditContext): Promise<AuthSession> {
    const user = await this.users.findByEmail(input.email);

    if (!user || !user.active) {
      await this.audit.record({
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'auth',
        entityId: null,
        after: { email: input.email, reason: 'INVALID_OR_INACTIVE_USER' },
        ...context,
      });
      throw invalidCredentials();
    }

    const validPassword = await this.passwords.verify(user.passwordHash, input.password);

    if (!validPassword) {
      await this.audit.record({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'auth',
        entityId: user.id,
        after: { email: input.email, reason: 'BAD_PASSWORD' },
        ...context,
      });
      throw invalidCredentials();
    }

    const now = this.clock.now();
    const accessToken = await this.signAccessToken(user);
    const refreshToken = this.tokens.createRefreshToken();

    await this.refreshTokens.create(
      this.buildRefreshTokenData(refreshToken.hash, user.id, now, context),
    );
    await this.users.recordLogin(user.id, now);

    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_SUCCEEDED',
      entityType: 'user',
      entityId: user.id,
      after: { email: user.email, role: user.role },
      ...context,
    });

    return {
      accessToken,
      refreshToken: refreshToken.token,
      user: toAuthUser(user),
    };
  }

  async refresh(rawRefreshToken: string, context: AuditContext): Promise<AuthSession> {
    const tokenHash = this.tokens.hashRefreshToken(rawRefreshToken);
    const stored = await this.refreshTokens.findByHash(tokenHash);
    const now = this.clock.now();

    if (!stored || stored.revokedAt !== null || stored.expiresAt <= now) {
      throw unauthorized('La sesión expiró; inicia sesión de nuevo');
    }

    const user = await this.users.findById(stored.userId);

    if (!user || !user.active) {
      await this.refreshTokens.revoke(tokenHash, now);
      throw unauthorized('La sesión expiró; inicia sesión de nuevo');
    }

    const nextRefreshToken = this.tokens.createRefreshToken();
    const rotated = await this.refreshTokens.rotate(
      tokenHash,
      this.buildRefreshTokenData(nextRefreshToken.hash, user.id, now, context),
      now,
    );

    if (!rotated) {
      throw unauthorized('La sesión expiró; inicia sesión de nuevo');
    }

    return {
      accessToken: await this.signAccessToken(user),
      refreshToken: nextRefreshToken.token,
      user: toAuthUser(user),
    };
  }

  async logout(rawRefreshToken: string): Promise<void> {
    const tokenHash = this.tokens.hashRefreshToken(rawRefreshToken);
    await this.refreshTokens.revoke(tokenHash, this.clock.now());
  }

  async authenticate(accessToken: string): Promise<AuthPrincipal> {
    let payload: Awaited<ReturnType<TokenService['verifyAccessToken']>>;

    try {
      payload = await this.tokens.verifyAccessToken(accessToken);
    } catch {
      throw unauthorized('Sesión inválida o expirada');
    }

    const user = await this.users.findById(payload.userId);

    if (!user || !user.active || user.tokenVersion !== payload.tokenVersion) {
      throw unauthorized('Sesión inválida o expirada');
    }

    return { user: toAuthUser(user) };
  }

  private async signAccessToken(user: UserRecord): Promise<string> {
    return this.tokens.signAccessToken({
      id: user.id,
      role: user.role,
      email: user.email,
      tokenVersion: user.tokenVersion,
    });
  }

  private buildRefreshTokenData(
    tokenHash: string,
    userId: string,
    now: Date,
    context: AuditContext,
  ): CreateRefreshTokenData {
    return {
      tokenHash,
      userId,
      expiresAt: new Date(now.getTime() + this.refreshTokenTtlDays * DAY_MS),
      userAgent: context.userAgent ?? null,
      ip: context.ip ?? null,
    };
  }
}
