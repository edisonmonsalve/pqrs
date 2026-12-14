import { env } from './config/env.js';
import { systemClock } from './infra/clock.js';
import { checkDatabase, db } from './infra/db/client.js';
import { Argon2PasswordHasher } from './infra/security/password.js';
import { JwtTokenService } from './infra/security/tokens.js';
import { DrizzleAuditWriter } from './modules/audit/audit.repository.js';
import { DrizzleRefreshTokenRepository } from './modules/auth/auth.repository.js';
import { AuthService } from './modules/auth/auth.service.js';
import { DrizzleCaseRepository } from './modules/cases/case.repository.js';
import { CaseService } from './modules/cases/case.service.js';
import { DrizzleUserRepository } from './modules/users/user.repository.js';
import { UserService } from './modules/users/user.service.js';

export function createContainer() {
  const users = new DrizzleUserRepository(db);
  const refreshTokens = new DrizzleRefreshTokenRepository(db);
  const audit = new DrizzleAuditWriter(db);
  const passwords = new Argon2PasswordHasher();
  const tokens = new JwtTokenService();

  const authService = new AuthService({
    users,
    refreshTokens,
    passwords,
    tokens,
    audit,
    clock: systemClock,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });

  const userService = new UserService({ users, passwords, audit });

  const caseService = new CaseService({
    cases: new DrizzleCaseRepository(db),
    audit,
    clock: systemClock,
  });

  return { authService, userService, caseService, checkDatabase };
}
