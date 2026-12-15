import { Router, type RequestHandler } from 'express';
import { reportPeriodQuerySchema, type Permission } from '@pqr/shared';
import { asyncHandler } from '../../infra/http/async-handler.js';
import type { ReportService } from './report.service.js';

export interface ReportRouterDeps {
  reportService: ReportService;
  requireAuth: RequestHandler;
  requirePermission: (permission: Permission) => RequestHandler;
}

export function createReportRouter(deps: ReportRouterDeps): Router {
  const router = Router();

  router.use(deps.requireAuth);

  router.get(
    '/summary',
    deps.requirePermission('reports:read'),
    asyncHandler(async (req, res) => {
      const query = reportPeriodQuerySchema.parse(req.query);
      const summary = await deps.reportService.summary(query);
      res.json({ data: summary });
    }),
  );

  return router;
}
