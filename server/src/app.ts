import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './infra/http/error-handler.js';
import { globalRateLimiter, loginRateLimiter } from './infra/http/rate-limit.js';
import { requestContext } from './infra/http/request-context.js';
import { logger } from './infra/logger.js';
import { createAuditRouter } from './modules/audit/audit.controller.js';
import type { AuditReader } from './modules/audit/audit.reader.js';
import { createAuthRouter } from './modules/auth/auth.controller.js';
import {
  createRequireAuth,
  requireAnyPermission,
  requirePermission,
} from './modules/auth/auth.middleware.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { createCaseRouter } from './modules/cases/case.controller.js';
import type { CaseService } from './modules/cases/case.service.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import type { MailIngestService } from './modules/mail-ingest/mail-ingest.service.js';
import { createReportRouter } from './modules/reports/report.controller.js';
import type { ReportService } from './modules/reports/report.service.js';
import { createTemplateRouter } from './modules/templates/template.controller.js';
import type { TemplateService } from './modules/templates/template.service.js';
import { createTermRouter } from './modules/terms/term.controller.js';
import type { TermService } from './modules/terms/term.service.js';
import { createUserRouter } from './modules/users/user.controller.js';
import type { UserService } from './modules/users/user.service.js';

export interface AppDependencies {
  authService: AuthService;
  userService: UserService;
  caseService: CaseService;
  termService: TermService;
  templateService: TemplateService;
  reportService: ReportService;
  auditReader: AuditReader;
  mailIngestService: MailIngestService;
  checkDatabase: () => Promise<void>;
}

export function createApp(deps: AppDependencies) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY ? 1 : false);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
    }),
  );
  app.use(requestContext);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) => req.url?.startsWith('/health') ?? false,
      },
      customProps: (req) => ({
        requestId: (req as unknown as { requestId?: string }).requestId,
      }),
    }),
  );

  app.get('/', (_req, res) => {
    res.json({ name: 'PQR Discol API', version: '0.1.0' });
  });

  app.use('/health', createHealthRouter(deps.checkDatabase));

  const requireAuth = createRequireAuth(deps.authService);
  const api = express.Router();
  api.use(globalRateLimiter);
  api.get('/', (_req, res) => {
    res.json({ data: { name: 'PQR Discol API', version: 'v1' } });
  });
  api.use(
    '/auth',
    createAuthRouter({
      service: deps.authService,
      requireAuth,
      loginRateLimiter,
      cookieSecure: env.COOKIE_SECURE,
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    }),
  );
  api.use(
    '/users',
    createUserRouter({
      userService: deps.userService,
      requireAuth,
      requirePermission,
    }),
  );
  api.use(
    '/terms',
    createTermRouter({
      termService: deps.termService,
      requireAuth,
      requirePermission,
      requireAnyPermission,
    }),
  );
  api.use(
    '/audit-events',
    createAuditRouter({
      auditReader: deps.auditReader,
      requireAuth,
      requirePermission,
    }),
  );
  api.use(
    '/reports',
    createReportRouter({
      reportService: deps.reportService,
      requireAuth,
      requirePermission,
    }),
  );
  api.use(
    '/templates',
    createTemplateRouter({
      templateService: deps.templateService,
      requireAuth,
      requirePermission,
    }),
  );
  api.use(
    '/cases',
    createCaseRouter({
      caseService: deps.caseService,
      mailIngestService: deps.mailIngestService,
      requireAuth,
      requirePermission,
    }),
  );

  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
