import { Router, type RequestHandler } from 'express';
import {
  calendarDateSchema,
  createClientSchema,
  createHolidaySchema,
  createPqrTypeSchema,
  createSlaRuleSchema,
  importHolidaysSchema,
  listHolidaysQuerySchema,
  updateClientSchema,
  updateHolidaySchema,
  updatePqrTypeSchema,
  updateSlaRuleSchema,
  type Permission,
} from '@pqr/shared';
import { z } from 'zod';
import { asyncHandler } from '../../infra/http/async-handler.js';
import { unauthorized } from '../../infra/http/errors.js';
import { validateBody } from '../../infra/http/validate.js';
import { buildAuditContext } from '../audit/audit.http.js';
import type { TermService } from './term.service.js';

export interface TermRouterDeps {
  termService: TermService;
  requireAuth: RequestHandler;
  requirePermission: (permission: Permission) => RequestHandler;
  requireAnyPermission: (permissions: readonly Permission[]) => RequestHandler;
}

const idSchema = z.string().uuid();

export function createTermRouter(deps: TermRouterDeps): Router {
  const router = Router();
  const service = deps.termService;

  const clientsAdmin = deps.requirePermission('admin:clients');
  const typesAdmin = deps.requirePermission('admin:types');
  const slaAdmin = deps.requirePermission('admin:sla');
  const holidaysAdmin = deps.requirePermission('admin:holidays');
  const clientsRead = deps.requireAnyPermission(['admin:clients', 'admin:sla']);
  const typesRead = deps.requireAnyPermission(['admin:types', 'admin:sla']);

  router.use(deps.requireAuth);

  // Clientes
  router.get(
    '/clients',
    clientsRead,
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.listClients() });
    }),
  );

  router.post(
    '/clients',
    clientsAdmin,
    validateBody(createClientSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const client = await service.createClient(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: client });
    }),
  );

  router.patch(
    '/clients/:id',
    clientsAdmin,
    validateBody(updateClientSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const client = await service.updateClient(id, req.body, actor, buildAuditContext(req));
      res.json({ data: client });
    }),
  );

  // Tipos de PQR
  router.get(
    '/pqr-types',
    typesRead,
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.listPqrTypes() });
    }),
  );

  router.post(
    '/pqr-types',
    typesAdmin,
    validateBody(createPqrTypeSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const pqrType = await service.createPqrType(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: pqrType });
    }),
  );

  router.patch(
    '/pqr-types/:id',
    typesAdmin,
    validateBody(updatePqrTypeSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const pqrType = await service.updatePqrType(id, req.body, actor, buildAuditContext(req));
      res.json({ data: pqrType });
    }),
  );

  // Reglas SLA / plazos
  router.get(
    '/sla-rules',
    slaAdmin,
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.listSlaRules() });
    }),
  );

  router.post(
    '/sla-rules',
    slaAdmin,
    validateBody(createSlaRuleSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const rule = await service.createSlaRule(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: rule });
    }),
  );

  router.patch(
    '/sla-rules/:id',
    slaAdmin,
    validateBody(updateSlaRuleSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const rule = await service.updateSlaRule(id, req.body, actor, buildAuditContext(req));
      res.json({ data: rule });
    }),
  );

  // Festivos
  router.get(
    '/holidays',
    holidaysAdmin,
    asyncHandler(async (req, res) => {
      const query = listHolidaysQuerySchema.parse(req.query);
      res.json({ data: await service.listHolidays(query.year) });
    }),
  );

  router.post(
    '/holidays/import',
    holidaysAdmin,
    validateBody(importHolidaysSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const result = await service.importHolidays(req.body, actor, buildAuditContext(req));
      res.json({ data: result });
    }),
  );

  router.post(
    '/holidays',
    holidaysAdmin,
    validateBody(createHolidaySchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const holiday = await service.createHoliday(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: holiday });
    }),
  );

  router.patch(
    '/holidays/:date',
    holidaysAdmin,
    validateBody(updateHolidaySchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const date = calendarDateSchema.parse(req.params.date);
      const holiday = await service.updateHoliday(date, req.body, actor, buildAuditContext(req));
      res.json({ data: holiday });
    }),
  );

  router.delete(
    '/holidays/:date',
    holidaysAdmin,
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const date = calendarDateSchema.parse(req.params.date);
      await service.deleteHoliday(date, actor, buildAuditContext(req));
      res.status(204).end();
    }),
  );

  return router;
}
