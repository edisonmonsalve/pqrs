import { Router, type Request, type RequestHandler, type Response } from 'express';
import { loginSchema, type LoginInput } from '@pqr/shared';
import { asyncHandler } from '../../infra/http/async-handler.js';
import { unauthorized } from '../../infra/http/errors.js';
import { requireTrustedOrigin } from '../../infra/http/trusted-origin.js';
import { validateBody } from '../../infra/http/validate.js';
import { buildAuditContext } from '../audit/audit.http.js';
import type { AuthService } from './auth.service.js';

export const REFRESH_COOKIE_NAME = 'pqr_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface AuthRouterDeps {
  service: AuthService;
  requireAuth: RequestHandler;
  loginRateLimiter: RequestHandler;
  cookieSecure: boolean;
  refreshTokenTtlDays: number;
}

function getRefreshCookie(req: Request): string | null {
  const value: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function setRefreshCookie(res: Response, token: string, deps: AuthRouterDeps): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: deps.cookieSecure,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: deps.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: Response, deps: AuthRouterDeps): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: deps.cookieSecure,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
  });
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();

  router.post(
    '/login',
    requireTrustedOrigin,
    deps.loginRateLimiter,
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const input = req.body as LoginInput;
      const session = await deps.service.login(input, buildAuditContext(req));
      setRefreshCookie(res, session.refreshToken, deps);

      res.json({
        data: {
          accessToken: session.accessToken,
          user: session.user,
        },
      });
    }),
  );

  router.post(
    '/refresh',
    requireTrustedOrigin,
    asyncHandler(async (req, res) => {
      const refreshToken = getRefreshCookie(req);
      if (!refreshToken) {
        throw unauthorized('No hay una sesión activa');
      }

      const session = await deps.service.refresh(refreshToken, buildAuditContext(req));
      setRefreshCookie(res, session.refreshToken, deps);

      res.json({
        data: {
          accessToken: session.accessToken,
          user: session.user,
        },
      });
    }),
  );

  router.post(
    '/logout',
    requireTrustedOrigin,
    asyncHandler(async (req, res) => {
      const refreshToken = getRefreshCookie(req);
      if (refreshToken) {
        await deps.service.logout(refreshToken);
      }

      clearRefreshCookie(res, deps);
      res.status(204).send();
    }),
  );

  router.get(
    '/me',
    deps.requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.auth) {
        throw unauthorized();
      }

      res.json({ data: req.auth.user });
    }),
  );

  return router;
}
