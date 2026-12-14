import { Router } from 'express';
import { asyncHandler } from '../../infra/http/async-handler.js';

export function createHealthRouter(checkDatabase: () => Promise<void>): Router {
  const router = Router();

  router.get('/live', (_req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  });

  router.get(
    '/ready',
    asyncHandler(async (req, res) => {
      try {
        await checkDatabase();
        res.json({
          status: 'ready',
          checks: { database: 'ok' },
          timestamp: new Date().toISOString(),
        });
      } catch {
        res.status(503).json({
          status: 'unavailable',
          checks: { database: 'error' },
          timestamp: new Date().toISOString(),
          requestId: req.requestId,
        });
      }
    }),
  );

  return router;
}
