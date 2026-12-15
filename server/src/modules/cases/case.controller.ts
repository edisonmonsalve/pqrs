import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import {
  addCaseNoteSchema,
  assignCaseSchema,
  classificationParamsSchema,
  classificationPreviewSchema,
  classifyCaseSchema,
  createCaseResponseSchema,
  createCaseSchema,
  createClientSchema,
  createPqrTypeSchema,
  listCasesQuerySchema,
  transitionCaseSchema,
  type Permission,
} from '@pqr/shared';
import { z } from 'zod';
import { asyncHandler } from '../../infra/http/async-handler.js';
import { unauthorized, validationError } from '../../infra/http/errors.js';
import { validateBody } from '../../infra/http/validate.js';
import { buildAuditContext } from '../audit/audit.http.js';
import type { MailIngestService } from '../mail-ingest/mail-ingest.service.js';
import type { CaseService } from './case.service.js';

export interface CaseRouterDeps {
  caseService: CaseService;
  mailIngestService: MailIngestService;
  requireAuth: RequestHandler;
  requirePermission: (permission: Permission) => RequestHandler;
}

const idSchema = z.string().uuid();

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

function uploadSingleFile(req: Request, res: Response, next: NextFunction): void {
  uploadMiddleware.single('file')(req, res, (error: unknown) => {
    if (error) {
      next(
        validationError(
          error instanceof Error
            ? `No se pudo recibir el archivo: ${error.message}`
            : 'No se pudo recibir el archivo',
        ),
      );
      return;
    }
    next();
  });
}

export function createCaseRouter(deps: CaseRouterDeps): Router {
  const router = Router();
  const service = deps.caseService;

  router.use(deps.requireAuth);

  // Datos de referencia para formularios y asignación (antes de /:id).
  // Parámetros de clasificación automática editables (RF-07 / ADR-019).
  router.get(
    '/classification-params',
    deps.requirePermission('admin:classification'),
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.getClassificationParams() });
    }),
  );

  router.put(
    '/classification-params',
    deps.requirePermission('admin:classification'),
    validateBody(classificationParamsSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const params = await service.updateClassificationParams(
        req.body,
        actor,
        buildAuditContext(req),
      );
      res.json({ data: params });
    }),
  );

  router.post(
    '/classification-params/preview',
    deps.requirePermission('admin:classification'),
    validateBody(classificationPreviewSchema),
    asyncHandler(async (req, res) => {
      const { params, sample } = req.body as {
        params: Parameters<CaseService['previewClassification']>[0];
        sample: Parameters<CaseService['previewClassification']>[1];
      };
      res.json({ data: service.previewClassification(params, sample) });
    }),
  );

  router.get(
    '/assignable-users',
    deps.requirePermission('cases:assign'),
    asyncHandler(async (_req, res) => {
      const users = await service.listAssignableUsers();
      res.json({ data: users });
    }),
  );

  router.get(
    '/clients',
    deps.requirePermission('cases:read'),
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.listClients() });
    }),
  );

  router.post(
    '/clients',
    deps.requirePermission('admin:clients'),
    validateBody(createClientSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const client = await service.createClient(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: client });
    }),
  );

  router.get(
    '/pqr-types',
    deps.requirePermission('cases:read'),
    asyncHandler(async (_req, res) => {
      res.json({ data: await service.listPqrTypes() });
    }),
  );

  router.post(
    '/pqr-types',
    deps.requirePermission('admin:types'),
    validateBody(createPqrTypeSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const pqrType = await service.createPqrType(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: pqrType });
    }),
  );

  router.get(
    '/',
    deps.requirePermission('cases:read'),
    asyncHandler(async (req, res) => {
      const query = listCasesQuerySchema.parse(req.query);
      const result = await service.list(query, req.auth?.user.id);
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
    deps.requirePermission('cases:create'),
    validateBody(createCaseSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const created = await service.create(req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: created });
    }),
  );

  router.get(
    '/:id',
    deps.requirePermission('cases:read'),
    asyncHandler(async (req, res) => {
      const id = idSchema.parse(req.params.id);
      res.json({ data: await service.detail(id, req.auth?.user.id) });
    }),
  );

  router.post(
    '/:id/assign',
    deps.requirePermission('cases:assign'),
    validateBody(assignCaseSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const updated = await service.assign(id, req.body, actor, buildAuditContext(req));
      res.json({ data: updated });
    }),
  );

  router.get(
    '/:id/emails/:emailId/attachments/:attachmentId/download',
    deps.requirePermission('cases:read'),
    asyncHandler(async (req, res) => {
      const caseId = idSchema.parse(req.params.id);
      const emailId = idSchema.parse(req.params.emailId);
      const attachmentId = idSchema.parse(req.params.attachmentId);
      const file = await service.downloadAttachment(caseId, emailId, attachmentId);
      res.setHeader('Content-Type', file.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      );
      res.send(file.content);
    }),
  );

  router.get(
    '/:id/emails/:emailId/raw',
    deps.requirePermission('cases:read'),
    asyncHandler(async (req, res) => {
      const caseId = idSchema.parse(req.params.id);
      const emailId = idSchema.parse(req.params.emailId);
      const file = await service.downloadRawEmail(caseId, emailId);
      res.setHeader('Content-Type', file.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      );
      res.send(file.content);
    }),
  );

  router.get(
    '/:id/emails/:emailId/html',
    deps.requirePermission('cases:read'),
    asyncHandler(async (req, res) => {
      const caseId = idSchema.parse(req.params.id);
      const emailId = idSchema.parse(req.params.emailId);
      res.json({ data: await service.emailHtml(caseId, emailId) });
    }),
  );

  router.post(
    '/:id/notes',
    deps.requirePermission('cases:note'),
    validateBody(addCaseNoteSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const note = await service.addNote(id, req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: note });
    }),
  );

  // Subida de un archivo nuevo para adjuntar a una respuesta (ADR-024):
  // se guarda como blob y devuelve su referencia para el borrador.
  router.post(
    '/:id/response-attachments',
    deps.requirePermission('cases:reply'),
    uploadSingleFile,
    asyncHandler(async (req, res) => {
      const id = idSchema.parse(req.params.id);
      await service.detail(id); // 404 si el caso no existe
      const file = (req as Request & { file?: Express.Multer.File }).file;
      if (!file) {
        throw validationError('Falta el archivo (campo «file»)');
      }
      const stored = await service.storeResponseUpload({
        filename: file.originalname,
        contentType: file.mimetype,
        content: file.buffer,
      });
      res.status(201).json({ data: stored });
    }),
  );

  router.post(
    '/:id/responses',
    deps.requirePermission('cases:reply'),
    validateBody(createCaseResponseSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const response = await service.createResponse(id, req.body, actor, buildAuditContext(req));
      res.status(201).json({ data: response });
    }),
  );

  router.get(
    '/:id/response-templates',
    deps.requirePermission('cases:read'),
    asyncHandler(async (req, res) => {
      const id = idSchema.parse(req.params.id);
      res.json({ data: await service.listResponseTemplatesForCase(id) });
    }),
  );

  router.post(
    '/:id/responses/:responseId/send',
    deps.requirePermission('cases:reply'),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const responseId = idSchema.parse(req.params.responseId);
      const sent = await service.sendResponse(id, responseId, actor, buildAuditContext(req));
      res.json({ data: sent });
    }),
  );

  router.post(
    '/:id/classify',
    deps.requirePermission('cases:create'),
    validateBody(classifyCaseSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const updated = await service.classify(id, req.body, actor, buildAuditContext(req));
      res.json({ data: updated });
    }),
  );

  router.post(
    '/alerts/run',
    deps.requirePermission('cases:assign'),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const result = await service.generateAlerts(actor, buildAuditContext(req));
      res.json({ data: result });
    }),
  );

  router.post(
    '/ingest-email',
    deps.requirePermission('cases:create'),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const result = await deps.mailIngestService.run(actor, buildAuditContext(req));
      res.json({ data: result });
    }),
  );

  router.post(
    '/:id/transition',
    deps.requirePermission('cases:transition'),
    validateBody(transitionCaseSchema),
    asyncHandler(async (req, res) => {
      const actor = req.auth?.user;
      if (!actor) throw unauthorized();
      const id = idSchema.parse(req.params.id);
      const updated = await service.transition(id, req.body, actor, buildAuditContext(req));
      res.json({ data: updated });
    }),
  );

  return router;
}
