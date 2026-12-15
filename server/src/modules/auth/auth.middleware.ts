import type { RequestHandler } from 'express';
import type { Permission } from '@pqr/shared';
import { asyncHandler } from '../../infra/http/async-handler.js';
import { forbidden, unauthorized } from '../../infra/http/errors.js';
import type { AuthService } from './auth.service.js';

export function createRequireAuth(authService: AuthService): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const authorization = req.header('authorization');

    if (!authorization?.startsWith('Bearer ')) {
      throw unauthorized();
    }

    const token = authorization.slice('Bearer '.length).trim();
    if (!token) {
      throw unauthorized();
    }

    req.auth = await authService.authenticate(token);
    next();
  });
}

export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    const principal = req.auth;

    if (!principal) {
      next(unauthorized());
      return;
    }

    if (!principal.user.permissions.includes(permission)) {
      next(forbidden());
      return;
    }

    next();
  };
}

export function requireAnyPermission(permissions: readonly Permission[]): RequestHandler {
  return (req, _res, next) => {
    const principal = req.auth;

    if (!principal) {
      next(unauthorized());
      return;
    }

    if (!permissions.some((permission) => principal.user.permissions.includes(permission))) {
      next(forbidden());
      return;
    }

    next();
  };
}
