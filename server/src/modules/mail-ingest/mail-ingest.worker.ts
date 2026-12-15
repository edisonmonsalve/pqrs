import { randomUUID } from 'node:crypto';
import type { AuditContext } from '../audit/audit.types.js';
import type { MailIngestService } from './mail-ingest.service.js';
import { SYSTEM_INGEST_ACTOR } from './mail-ingest.service.js';
import type { IngestRunResult } from './mail-ingest.types.js';

export interface IngestWorkerLogger {
  info: (obj: object, message?: string) => void;
  warn: (obj: object, message?: string) => void;
  error: (obj: object, message?: string) => void;
}

export type IngestRunner = Pick<MailIngestService, 'isConfigured' | 'run'>;

export interface MailIngestWorkerDeps {
  runner: IngestRunner;
  /** Intervalo entre corridas, en milisegundos. */
  intervalMs: number;
  enabled: boolean;
  logger: IngestWorkerLogger;
  /** Ejecutar una primera corrida apenas arranca (por defecto true si está habilitado). */
  runOnStart?: boolean;
}

export type IngestTickOutcome =
  | { status: 'completed'; result: IngestRunResult }
  | { status: 'skipped'; reason: 'disabled' | 'not-configured' | 'already-running' }
  | { status: 'failed'; error: string };

const noopLogger: IngestWorkerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/**
 * Worker programado de ingesta IMAP (ADR-012): dispara corridas de
 * MailIngestService.run con el actor de sistema a un intervalo fijo, sin
 * solapar corridas consigo mismo ni con el disparo manual prolongado. Los
 * fallos del proveedor se registran y no detienen el intervalo; el cursor
 * UID solo avanza por mensaje confirmado (lógica del servicio), así que una
 * corrida fallida simplemente se reintentará en el siguiente tick.
 */
export class MailIngestWorker {
  private readonly runner: IngestRunner;
  private readonly intervalMs: number;
  private readonly enabled: boolean;
  private readonly logger: IngestWorkerLogger;
  private readonly runOnStart: boolean;

  private timer: NodeJS.Timeout | null = null;
  private running: Promise<IngestTickOutcome> | null = null;
  private stopped = false;

  constructor(deps: MailIngestWorkerDeps) {
    this.runner = deps.runner;
    this.intervalMs = Math.max(1_000, Math.trunc(deps.intervalMs));
    this.enabled = deps.enabled;
    this.logger = deps.logger ?? noopLogger;
    this.runOnStart = deps.runOnStart ?? true;
  }

  get isRunning(): boolean {
    return this.running !== null;
  }

  start(): void {
    if (this.timer) return;
    this.stopped = false;

    if (!this.enabled) {
      this.logger.info(
        { intervalMs: this.intervalMs },
        'Worker de ingesta IMAP deshabilitado (IMAP_WORKER_ENABLED=false)',
      );
      return;
    }
    if (!this.runner.isConfigured) {
      this.logger.info(
        {},
        'Worker de ingesta IMAP omitido: IMAP no está configurado en el entorno',
      );
      return;
    }

    this.logger.info(
      { intervalMs: this.intervalMs, runOnStart: this.runOnStart },
      'Worker de ingesta IMAP iniciado',
    );

    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();

    if (this.runOnStart) {
      void this.tick();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.running) {
      await this.running.catch(() => undefined);
    }
  }

  async tick(): Promise<IngestTickOutcome> {
    if (this.stopped) return { status: 'skipped', reason: 'disabled' };
    if (!this.enabled) return { status: 'skipped', reason: 'disabled' };
    if (!this.runner.isConfigured) return { status: 'skipped', reason: 'not-configured' };
    if (this.running) {
      this.logger.warn({}, 'Corrida de ingesta en curso; se omite este tick');
      return { status: 'skipped', reason: 'already-running' };
    }

    const runPromise = this.execute();
    this.running = runPromise;
    try {
      return await runPromise;
    } finally {
      if (this.running === runPromise) {
        this.running = null;
      }
    }
  }

  private async execute(): Promise<IngestTickOutcome> {
    const context: AuditContext = {
      ip: null,
      userAgent: 'pqr-mail-ingest-worker',
      requestId: `ingest-worker-${randomUUID()}`,
    };

    try {
      const result = await this.runner.run(SYSTEM_INGEST_ACTOR, context);
      this.logger.info(
        {
          scanned: result.scanned,
          created: result.created,
          attached: result.attached,
          duplicates: result.duplicates,
          failed: result.failed,
          hasMore: result.hasMore,
        },
        'Corrida de ingesta IMAP completada',
      );
      return { status: 'completed', result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'Corrida de ingesta IMAP falló; sigue el intervalo');
      return { status: 'failed', error: message };
    }
  }
}
