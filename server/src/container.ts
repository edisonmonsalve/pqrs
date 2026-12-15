import { env } from './config/env.js';
import { resolveUploadBaseDir } from './config/storage.js';
import { systemClock } from './infra/clock.js';
import { checkDatabase, db } from './infra/db/client.js';
import { SmtpMailer } from './infra/mail/mailer.js';
import { Argon2PasswordHasher } from './infra/security/password.js';
import { JwtTokenService } from './infra/security/tokens.js';
import { DrizzleAuditWriter } from './modules/audit/audit.repository.js';
import { DrizzleAuditReader } from './modules/audit/audit.reader.js';
import { DrizzleRefreshTokenRepository } from './modules/auth/auth.repository.js';
import { AuthService } from './modules/auth/auth.service.js';
import { DrizzleCaseRepository } from './modules/cases/case.repository.js';
import { CaseService } from './modules/cases/case.service.js';
import { ImapFlowMailSource } from './modules/mail-ingest/imap-source.js';
import {
  DrizzleMailIngestRepository,
  FsAttachmentStorage,
} from './modules/mail-ingest/mail-ingest.repository.js';
import { MailIngestService } from './modules/mail-ingest/mail-ingest.service.js';
import { MailIngestWorker } from './modules/mail-ingest/mail-ingest.worker.js';
import { logger } from './infra/logger.js';
import { DrizzleTermRepository } from './modules/terms/term.repository.js';
import { TermService } from './modules/terms/term.service.js';
import { DrizzleTemplateRepository } from './modules/templates/template.repository.js';
import { DrizzleReportRepository } from './modules/reports/report.repository.js';
import { ReportService } from './modules/reports/report.service.js';
import { TemplateService } from './modules/templates/template.service.js';
import { DrizzleUserRepository } from './modules/users/user.repository.js';
import { UserService } from './modules/users/user.service.js';

export function createContainer() {
  const users = new DrizzleUserRepository(db);
  const refreshTokens = new DrizzleRefreshTokenRepository(db);
  const audit = new DrizzleAuditWriter(db);
  const passwords = new Argon2PasswordHasher();
  const tokens = new JwtTokenService();

  const authService = new AuthService({
    users,
    refreshTokens,
    passwords,
    tokens,
    audit,
    clock: systemClock,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });

  const userService = new UserService({ users, passwords, audit });
  const termService = new TermService({
    terms: new DrizzleTermRepository(db),
    audit,
  });
  const templateService = new TemplateService({
    templates: new DrizzleTemplateRepository(db),
    audit,
  });
  const reportService = new ReportService({
    reports: new DrizzleReportRepository(db),
    clock: systemClock,
  });
  const auditReader = new DrizzleAuditReader(db);

  const uploadBaseDir = resolveUploadBaseDir();
  const attachmentStorage = new FsAttachmentStorage(uploadBaseDir);

  const caseService = new CaseService({
    cases: new DrizzleCaseRepository(db),
    audit,
    clock: systemClock,
    files: attachmentStorage,
    mailer: new SmtpMailer({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      from: env.SMTP_FROM,
    }),
  });

  const mailIngestService = new MailIngestService({
    source: new ImapFlowMailSource({
      host: env.IMAP_HOST,
      port: env.IMAP_PORT,
      secure: env.IMAP_SECURE,
      user: env.IMAP_USER,
      password: env.IMAP_PASSWORD,
      mailboxEmail: env.IMAP_MAILBOX_EMAIL,
    }),
    repository: new DrizzleMailIngestRepository(db),
    storage: attachmentStorage,
    audit,
    clock: systemClock,
    maxMessagesPerRun: env.IMAP_MAX_MESSAGES_PER_RUN,
    autoClassifier: caseService,
    classificationParamsProvider: () => caseService.getClassificationParams(),
    alertsPort: caseService,
  });

  const mailIngestWorker = new MailIngestWorker({
    runner: mailIngestService,
    intervalMs: env.IMAP_POLL_INTERVAL_SECONDS * 1000,
    enabled: env.IMAP_WORKER_ENABLED,
    logger,
  });

  return {
    authService,
    userService,
    caseService,
    termService,
    templateService,
    reportService,
    auditReader,
    mailIngestService,
    mailIngestWorker,
    checkDatabase,
  };
}
