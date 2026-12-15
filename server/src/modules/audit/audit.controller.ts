import { Router, type RequestHandler } from 'express';
import { listAuditEventsQuerySchema, type Permission } from '@pqr/shared';
import { asyncHandler } from '../../infra/http/async-handler.js';
import type { AuditReader } from './audit.reader.js';

export interface AuditRouterDeps {
  auditReader: AuditReader;
  requireAuth: RequestHandler;
  requirePermission: (permission: Permission) => RequestHandler;
}

export function createAuditRouter(deps: AuditRouterDeps): Router {
  const router = Router();

  router.use(deps.requireAuth);

  router.get(
    '/',
    deps.requirePermission('audit:read'),
    asyncHandler(async (req, res) => {
      const query = listAuditEventsQuerySchema.parse(req.query);
      const result = await deps.auditReader.list(query);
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

  return router;
}
