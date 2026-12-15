import { Router, type RequestHandler } from 'express';
import {
  createResponseTemplateSchema,
  updateResponseTemplateSchema,
  type Permission,
} from '@pqr/shared';
import { z } from 'zod';
import { asyncHandler } from '../../infra/http/async-handler.js';
import { unauthorized } from '../../infra/http/errors.js';
import { validateBody } from '../../infra/http/validate.js';
import { buildAuditContext } from '../audit/audit.http.js';
import type { TemplateService } from './template.service.js';

export interface TemplateRouterDeps {
  templateService: TemplateService;
  requireAuth: RequestHandler;
  requirePermission: (permission: Permission) => RequestHandler;
}

const idSchema = z.string().uuid();

export function createTemplateRouter(deps: TemplateRouterDeps): Router {
  const router = Router();
  const service = deps.templateService;
  const adminOnly = deps.requirePermission('admin:templates');

  router.use(deps.requireAuth);

  router.get(
    '/',
    adminOnly,
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.list() });
    }),
  );

  router.post(
    '/',
    adminOnly,
    validateBody(createResponseTemplateSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const template = await service.create(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: template });
    }),
  );

  router.patch(
    '/:id',
    adminOnly,
    validateBody(updateResponseTemplateSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const template = await service.update(id, req.body, actor, buildAuditContext(req));
      res.json({ data: template });
    }),
  );

  return router;
}
