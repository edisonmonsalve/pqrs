import { Router, type RequestHandler } from 'express';
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserSchema,
  type Permission,
} from '@pqr/shared';
import { z } from 'zod';
import { asyncHandler } from '../../infra/http/async-handler.js';
import { unauthorized } from '../../infra/http/errors.js';
import { validateBody } from '../../infra/http/validate.js';
import { buildAuditContext } from '../audit/audit.http.js';
import type { UserService } from './user.service.js';

export interface UserRouterDeps {
  userService: UserService;
  requireAuth: RequestHandler;
  requirePermission: (permission: Permission) => RequestHandler;
}

const idSchema = z.string().uuid();

export function createUserRouter(deps: UserRouterDeps): Router {
  const router = Router();
  const adminOnly = deps.requirePermission('admin:users');

  router.use(deps.requireAuth);

  router.get(
    '/',
    adminOnly,
    asyncHandler(async (req, res) => {
      const query = listUsersQuerySchema.parse(req.query);
      const result = await deps.userService.list(query);
      const totalPages = Math.max(1, Math.ceil(result.total / query.pageSize));

      res.json({
        data: result.items,
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          total: result.total,
          totalPages,
        },
      });
    }),
  );

  router.post(
    '/',
    adminOnly,
    validateBody(createUserSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) {
        throw unauthorized();
      }

      const user = await deps.userService.create(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: user });
    }),
  );

  router.patch(
    '/:id',
    adminOnly,
    validateBody(updateUserSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) {
        throw unauthorized();
      }

      const id = idSchema.parse(req.params.id);
      const user = await deps.userService.update(id, req.body, actor, buildAuditContext(req));
      res.json({ data: user });
    }),
  );

  return router;
}
