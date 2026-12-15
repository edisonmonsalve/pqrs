import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditContext } from '../audit/audit.types.js';
import { MailIngestWorker, type IngestWorkerLogger } from './mail-ingest.worker.js';
import type { IngestActor, IngestRunResult } from './mail-ingest.types.js';

function makeResult(overrides: Partial<IngestRunResult> = {}): IngestRunResult {
  return {
    scanned: 2,
    created: 1,
    attached: 0,
    duplicates: 1,
    failed: 0,
    limit: 100,
    hasMore: false,
    mailboxEmail: 'pqr@discol.com',
    lastUid: 102,
    ...overrides,
  };
}

class FakeLogger implements IngestWorkerLogger {
  readonly infos: Array<{ obj: object; message?: string }> = [];
  readonly warns: Array<{ obj: object; message?: string }> = [];
  readonly errors: Array<{ obj: object; message?: string }> = [];

  info(obj: object, message?: string): void {
    this.infos.push({ obj, message });
  }

  warn(obj: object, message?: string): void {
    this.warns.push({ obj, message });
  }

  error(obj: object, message?: string): void {
    this.errors.push({ obj, message });
  }
}

class FakeRunner {
  isConfigured = true;
  readonly calls: Array<{ actor: IngestActor; context: AuditContext }> = [];
  behavior: () => Promise<IngestRunResult> = async () => makeResult();

  async run(actor: IngestActor, context: AuditContext): Promise<IngestRunResult> {
    this.calls.push({ actor, context });
    return this.behavior();
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeWorker(overrides: Partial<ConstructorParameters<typeof MailIngestWorker>[0]> = {}) {
  const runner = new FakeRunner();
  const logger = new FakeLogger();
  const worker = new MailIngestWorker({
    runner,
    intervalMs: 1_000,
    enabled: true,
    logger,
    runOnStart: false,
    ...overrides,
  });
  return { worker, runner, logger };
}

describe('MailIngestWorker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
  });

  it('does nothing when disabled', async () => {
    const { worker, runner, logger } = makeWorker({ enabled: false });

    worker.start();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(runner.calls).toHaveLength(0);
    expect(logger.infos.some((entry) => entry.message?.includes('deshabilitado'))).toBe(true);
    await expect(worker.tick()).resolves.toEqual({ status: 'skipped', reason: 'disabled' });
    await worker.stop();
  });

  it('does not schedule when IMAP is not configured', async () => {
    const { worker, runner } = makeWorker();
    runner.isConfigured = false;

    worker.start();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(runner.calls).toHaveLength(0);
    await expect(worker.tick()).resolves.toEqual({
      status: 'skipped',
      reason: 'not-configured',
    });
    await worker.stop();
  });

  it('runs on each interval with the system actor and worker context', async () => {
    const { worker, runner } = makeWorker();

    worker.start();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(runner.calls).toHaveLength(2);
    expect(runner.calls[0]?.actor).toEqual({ id: null, role: null });
    expect(runner.calls[0]?.context.userAgent).toBe('pqr-mail-ingest-worker');
    expect(runner.calls[0]?.context.requestId).toMatch(/^ingest-worker-/);
    await worker.stop();
  });

  it('runs once on start when runOnStart is enabled', async () => {
    const { worker, runner } = makeWorker({ runOnStart: true });

    worker.start();
    expect(runner.calls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runner.calls).toHaveLength(2);
    await worker.stop();
  });

  it('skips ticks while a run is already in progress', async () => {
    const { worker, runner } = makeWorker();
    const pending = deferred<IngestRunResult>();
    runner.behavior = () => pending.promise;

    const first = worker.tick();
    await expect(worker.tick()).resolves.toEqual({
      status: 'skipped',
      reason: 'already-running',
    });

    pending.resolve(makeResult());
    await expect(first).resolves.toMatchObject({ status: 'completed' });
    expect(runner.calls).toHaveLength(1);
    await worker.stop();
  });

  it('logs failures and keeps the interval alive', async () => {
    const { worker, runner, logger } = makeWorker();
    let attempts = 0;
    runner.behavior = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('IMAP no responde');
      return makeResult();
    };

    await expect(worker.tick()).resolves.toEqual({
      status: 'failed',
      error: 'IMAP no responde',
    });
    expect(logger.errors).toHaveLength(1);

    worker.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runner.calls).toHaveLength(2);
    await worker.stop();
  });

  it('stop waits for the in-flight run and prevents further ticks', async () => {
    const { worker, runner } = makeWorker({ runOnStart: true });
    const pending = deferred<IngestRunResult>();
    runner.behavior = () => pending.promise;

    worker.start();
    expect(runner.calls).toHaveLength(1);
    expect(worker.isRunning).toBe(true);

    let stopped = false;
    const stopping = worker.stop().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);

    pending.resolve(makeResult());
    await stopping;
    expect(stopped).toBe(true);
    expect(worker.isRunning).toBe(false);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(runner.calls).toHaveLength(1);
    await expect(worker.tick()).resolves.toEqual({ status: 'skipped', reason: 'disabled' });
  });
});
