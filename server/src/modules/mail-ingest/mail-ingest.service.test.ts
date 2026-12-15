import type { AuthUser } from '@pqr/shared';
import { emailInlineAssetUrl } from '@pqr/shared';
import { describe, expect, it } from 'vitest';
import type { Clock } from '../../infra/clock.js';
import type { AuditEventInput, AuditWriter } from '../audit/audit.types.js';
import { blobStorageKey } from './mail-assets.js';
import { sha256Hex } from './mail-parser.js';
import { MailIngestService, SYSTEM_INGEST_ACTOR } from './mail-ingest.service.js';
import type {
  AttachmentStorage,
  MailIngestRepository,
  MailSource,
  MailboxRecord,
  NewIngestedCaseData,
  ParsedInboundEmail,
} from './mail-ingest.types.js';

const ACTOR_ID = '44444444-4444-4444-8444-444444444444';
const MAILBOX_ID = '66666666-6666-4666-8666-666666666666';

const actor: AuthUser = {
  id: ACTOR_ID,
  email: 'coordinadora@discol.test',
  fullName: 'Coordinadora',
  role: 'COORDINADOR',
  active: true,
  permissions: ['cases:create'],
};

const fixedClock: Clock = { now: () => new Date('2026-01-02T15:00:00.000Z') };

function makeMessage(overrides: Partial<ParsedInboundEmail>): ParsedInboundEmail {
  return {
    uid: 101,
    messageId: 'msg-101@example.com',
    subject: 'Solicitud de prueba',
    fromEmail: 'ciudadano@example.com',
    fromName: 'Ciudadano',
    to: ['pqr@discol.com'],
    cc: [],
    dateHeader: new Date('2026-01-02T10:00:00.000Z'),
    internalDate: new Date('2026-01-02T10:01:00.000Z'),
    text: 'Cuerpo del mensaje',
    html: null,
    inReplyTo: null,
    references: null,
    attachments: [],
    raw: Buffer.from('raw mime'),
    ...overrides,
  };
}

class FakeSource implements MailSource {
  readonly isConfigured: boolean;
  readonly mailboxEmail = 'pqr@discol.com';
  readonly messages: ParsedInboundEmail[];

  constructor(messages: ParsedInboundEmail[], configured = true) {
    this.messages = messages;
    this.isConfigured = configured;
  }

  async getUidValidity(): Promise<number> {
    return 12345;
  }

  async listNewMessages(sinceUid: number, limit?: number): Promise<ParsedInboundEmail[]> {
    const filtered = this.messages.filter((message) => message.uid > sinceUid);
    return limit ? filtered.slice(0, limit) : filtered;
  }
}

class FakeRepository implements MailIngestRepository {
  readonly mailbox: MailboxRecord = {
    id: MAILBOX_ID,
    email: 'pqr@discol.com',
    uidValidity: 0,
    lastUid: 0,
  };
  readonly existingHashes = new Set<string>();
  readonly existingFingerprints = new Set<string>();
  readonly created: NewIngestedCaseData[] = [];
  readonly attached: NewIngestedCaseData[] = [];
  readonly extraReferencedKeys = new Set<string>();
  cursor: { uidValidity: number; lastUid: number } | null = null;
  createError: unknown = null;

  async ensureMailbox(): Promise<MailboxRecord> {
    return this.mailbox;
  }

  async findReferencedAttachmentKeys(storageKeys: string[]): Promise<string[]> {
    const stored = new Set([
      ...this.extraReferencedKeys,
      ...[...this.created, ...this.attached].flatMap((data) =>
        data.attachments.map((attachment) => attachment.storageKey),
      ),
    ]);
    return storageKeys.filter((storageKey) => stored.has(storageKey));
  }

  async messageExists(
    _mailboxId: string,
    messageIdHash: string,
    fingerprint: string,
  ): Promise<boolean> {
    return this.existingHashes.has(messageIdHash) || this.existingFingerprints.has(fingerprint);
  }

  async createIngestedCase(data: NewIngestedCaseData): Promise<string> {
    if (this.createError) throw this.createError;
    this.created.push(data);
    return data.caseId;
  }

  readonly threadMap = new Map<string, string>();

  async findCaseIdByAnyMessageId(messageIds: string[]): Promise<string | null> {
    for (const id of messageIds) {
      const found = this.threadMap.get(id);
      if (found) return found;
    }
    return null;
  }

  async attachEmailToCase(data: NewIngestedCaseData): Promise<void> {
    this.attached.push(data);
  }

  async updateCursor(_mailboxId: string, uidValidity: number, lastUid: number): Promise<void> {
    this.cursor = { uidValidity, lastUid };
  }
}

class FakeStorage implements AttachmentStorage {
  readonly files = new Map<string, Buffer>();
  async save(storageKey: string, content: Buffer): Promise<void> {
    this.files.set(storageKey, content);
  }
  async read(storageKey: string): Promise<Buffer> {
    const content = this.files.get(storageKey);
    if (!content) throw new Error('Archivo no encontrado en la prueba');
    return content;
  }
  async remove(storageKey: string): Promise<void> {
    this.files.delete(storageKey);
  }
}

class FakeAudit implements AuditWriter {
  readonly events: AuditEventInput[] = [];
  async record(event: AuditEventInput): Promise<void> {
    this.events.push(event);
  }
}

class FakeAutoClassifier {
  readonly calls: Array<{ caseId: string; clientCode: string; pqrTypeCode: string }> = [];
  shouldThrow = false;

  async classifyAutomatically(
    caseId: string,
    suggestion: { clientCode: string; pqrTypeCode: string; signals: string[] },
  ): Promise<boolean> {
    this.calls.push({
      caseId,
      clientCode: suggestion.clientCode,
      pqrTypeCode: suggestion.pqrTypeCode,
    });
    if (this.shouldThrow) throw new Error('radicado duplicado');
    return true;
  }
}

class FakeAlertsPort {
  calls = 0;
  shouldThrow = false;

  async generateAlerts(): Promise<unknown> {
    this.calls += 1;
    if (this.shouldThrow) throw new Error('alertas no disponibles');
    return { scanned: 0, created: 0, skipped: 0 };
  }
}

function makeService(
  messages: ParsedInboundEmail[],
  configured = true,
  maxMessagesPerRun = 100,
  autoClassifier?: FakeAutoClassifier,
  alertsPort?: FakeAlertsPort,
) {
  const repository = new FakeRepository();
  const storage = new FakeStorage();
  const audit = new FakeAudit();
  const service = new MailIngestService({
    source: new FakeSource(messages, configured),
    repository,
    storage,
    audit,
    clock: fixedClock,
    maxMessagesPerRun,
    ...(autoClassifier ? { autoClassifier } : {}),
    ...(alertsPort ? { alertsPort } : {}),
  });
  return { service, repository, storage, audit };
}

describe('MailIngestService', () => {
  it('ingests new messages, skips duplicates and advances the cursor', async () => {
    const duplicate = makeMessage({ uid: 101, messageId: 'dup@example.com' });
    const withAttachment = makeMessage({
      uid: 102,
      messageId: 'new-1@example.com',
      subject: 'Con adjunto',
      html: '<p>Factura adjunta</p>',
      attachments: [
        {
          filename: 'factura.pdf',
          contentType: 'application/pdf',
          content: Buffer.from('pdf-bytes'),
        },
      ],
    });
    const plain = makeMessage({ uid: 103, messageId: 'new-2@example.com', subject: 'Otro asunto' });
    const { service, repository, storage, audit } = makeService([duplicate, withAttachment, plain]);
    repository.existingHashes.add(sha256Hex('dup@example.com'));

    const result = await service.run(actor, { requestId: 'req-1' });

    expect(result).toMatchObject({
      scanned: 3,
      created: 2,
      duplicates: 1,
      failed: 0,
      lastUid: 103,
    });
    expect(repository.created).toHaveLength(2);
    expect(repository.created[0]?.subject).toBe('Con adjunto');
    expect(repository.created[0]?.attachments).toHaveLength(1);
    expect(repository.created[0]?.attachments[0]?.filename).toBe('factura.pdf');
    expect(repository.created[0]?.attachments[0]?.sha256).toBe(sha256Hex(Buffer.from('pdf-bytes')));
    expect(repository.cursor).toEqual({ uidValidity: 12345, lastUid: 103 });
    // El HTML queda fuera de la BD: se guarda como archivo referenciado por ruta.
    const first = repository.created[0];
    expect(first?.bodyHtmlPath).toBe(`${first?.caseId}/${first?.emailId}.html`);
    expect(first?.rawPath).toBe(`${first?.caseId}/${first?.emailId}.eml`);
    expect(first?.bodyHtmlPath).toContain('.html');
    expect(storage.files.get(first?.bodyHtmlPath ?? '')?.toString()).toBe('<p>Factura adjunta</p>');
    // Raw .eml + HTML + adjunto del creado con HTML + raw .eml del plano = 4 archivos.
    expect(storage.files.size).toBe(4);
    expect(audit.events.at(-1)?.action).toBe('EMAIL_INGEST_RUN');
  });

  it('runs with the system actor (scheduled worker) recording null actor and SCHEDULED origin', async () => {
    const { service, repository, audit } = makeService([makeMessage({})]);

    const result = await service.run(SYSTEM_INGEST_ACTOR, {
      userAgent: 'pqr-mail-ingest-worker',
      requestId: 'ingest-worker-test',
    });

    expect(result).toMatchObject({ scanned: 1, created: 1 });
    expect(repository.created[0]?.actorUserId).toBeNull();
    expect(repository.created[0]?.actorRole).toBeNull();
    const event = audit.events.at(-1);
    expect(event?.actorUserId).toBeNull();
    expect(event?.actorRole).toBeNull();
    expect(event?.after).toMatchObject({ origin: 'SCHEDULED' });
  });

  it('does not audit scheduled empty runs but audits manual empty runs', async () => {
    const scheduled = makeService([]);
    const scheduledResult = await scheduled.service.run(SYSTEM_INGEST_ACTOR, {});
    expect(scheduledResult.scanned).toBe(0);
    expect(scheduled.audit.events.some((event) => event.action === 'EMAIL_INGEST_RUN')).toBe(false);

    const manual = makeService([]);
    await manual.service.run(actor, {});
    const event = manual.audit.events.at(-1);
    expect(event?.action).toBe('EMAIL_INGEST_RUN');
    expect(event?.after).toMatchObject({ scanned: 0, origin: 'MANUAL' });
  });

  it('evaluates alerts after every run and survives alert failures (ADR-025)', async () => {
    const alertsPort = new FakeAlertsPort();
    const empty = makeService([], true, 100, undefined, alertsPort);
    await empty.service.run(SYSTEM_INGEST_ACTOR, {});
    expect(alertsPort.calls).toBe(1);

    alertsPort.shouldThrow = true;
    const withMessage = makeService([makeMessage({})], true, 100, undefined, alertsPort);
    const result = await withMessage.service.run(actor, {});
    expect(result.created).toBe(1);
    expect(alertsPort.calls).toBe(2);
  });

  it('extracts labeled mail fields (RF-03) into the ingested case data', async () => {
    const labeled = makeMessage({
      uid: 110,
      messageId: 'acuacar-form@example.com',
      html: '<table><tr><td>Póliza</td><td>720562</td></tr><tr><td>Nombre completo</td><td>María Pérez</td></tr><tr><td>Cedula</td><td></td></tr><tr><td>Descripción solicitud del usuario</td><td>Solicito revisión</td></tr></table>',
      text: null,
    });
    const { service, repository } = makeService([labeled]);

    const result = await service.run(actor, {});

    expect(result.created).toBe(1);
    expect(repository.created[0]?.mailFields).toMatchObject({
      poliza: '720562',
      nombre: 'María Pérez',
      documento: null,
      descripcion: 'Solicito revisión',
    });
  });

  it('leaves mailFields null when the body has no known labels', async () => {
    const { service, repository } = makeService([makeMessage({})]);

    await service.run(actor, {});

    expect(repository.created[0]?.mailFields).toBeNull();
  });

  it('auto-classifies a new case when client and type are unambiguous (RF-07)', async () => {
    const autoClassifier = new FakeAutoClassifier();
    const message = makeMessage({
      uid: 120,
      messageId: 'auto-clasifica@example.com',
      subject: 'Queja por el servicio',
      fromEmail: 'formularios@acuacar.com',
      text: 'Presento una queja por la atención recibida.',
    });
    const { service, repository } = makeService([message], true, 100, autoClassifier);

    const result = await service.run(actor, {});

    expect(result.created).toBe(1);
    expect(repository.created).toHaveLength(1);
    expect(autoClassifier.calls).toHaveLength(1);
    expect(autoClassifier.calls[0]).toMatchObject({ clientCode: 'ACU', pqrTypeCode: 'QUE' });
    expect(autoClassifier.calls[0]?.caseId).toBe(repository.created[0]?.caseId);
  });

  it('does not auto-classify without unambiguous signals and survives classifier failures', async () => {
    const autoClassifier = new FakeAutoClassifier();
    const ambiguous = makeMessage({
      uid: 121,
      messageId: 'ambiguo@example.com',
      text: 'Buen día, tengo una consulta general.',
    });
    const failing = makeService([ambiguous], true, 100, autoClassifier);
    const first = await failing.service.run(actor, {});
    expect(first.created).toBe(1);
    expect(autoClassifier.calls).toHaveLength(0);

    autoClassifier.shouldThrow = true;
    const strong = makeMessage({
      uid: 122,
      messageId: 'fuerte@example.com',
      subject: 'Reclamo por mi factura',
      fromEmail: 'formularios@acuacar.com',
      text: 'Presento un reclamo formal.',
    });
    const second = makeService([strong], true, 100, autoClassifier);
    const secondResult = await second.service.run(actor, {});
    // El clasificador falló, pero la ingesta creó el caso y avanzó el cursor.
    expect(secondResult.created).toBe(1);
    expect(second.repository.created).toHaveLength(1);
    expect(autoClassifier.calls).toHaveLength(1);
  });

  it('skips duplicates by content fingerprint even when the Message-ID differs', async () => {
    const repeated = makeMessage({ uid: 105, messageId: 'reenvio@example.com' });
    const fingerprint = sha256Hex(
      [
        repeated.fromEmail,
        (repeated.dateHeader ?? repeated.internalDate)?.toISOString() ?? '',
        repeated.subject ?? '',
        repeated.text ?? repeated.html ?? '',
      ].join('|'),
    );
    const { service, repository, storage } = makeService([repeated]);
    repository.existingFingerprints.add(fingerprint);

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 1, created: 0, duplicates: 1, failed: 0 });
    expect(repository.created).toHaveLength(0);
    expect(storage.files.size).toBe(0);
  });

  it('treats a unique-constraint race as duplicate and cleans up already written files', async () => {
    const message = makeMessage({
      uid: 106,
      messageId: 'race@example.com',
      html: '<p>Duplicado concurrente</p>',
      attachments: [
        {
          filename: 'nota.txt',
          contentType: 'text/plain',
          content: Buffer.from('nota'),
        },
      ],
    });
    const { service, repository, storage } = makeService([message]);
    repository.createError = Object.assign(new Error('Duplicate entry'), {
      code: 'ER_DUP_ENTRY',
    });

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 1, created: 0, duplicates: 1, failed: 0 });
    expect(storage.files.size).toBe(0);
    expect(repository.cursor).toEqual({ uidValidity: 12345, lastUid: 106 });
  });

  it('cleans up stored files and does not advance the cursor when the transaction fails', async () => {
    const message = makeMessage({
      uid: 107,
      messageId: 'fail@example.com',
      html: '<p>No se guardará</p>',
      attachments: [
        {
          filename: 'nota.txt',
          contentType: 'text/plain',
          content: Buffer.from('nota'),
        },
      ],
    });
    const { service, repository, storage } = makeService([message]);
    repository.createError = new Error('conexión perdida');

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 1, created: 0, failed: 1 });
    expect(result.lastUid).toBe(0);
    expect(repository.cursor).toBeNull();
    expect(storage.files.size).toBe(0);
  });

  it('respects the per-run message limit and reports hasMore', async () => {
    const messages = [101, 102, 103].map((uid) =>
      makeMessage({ uid, messageId: `msg-${uid}@example.com` }),
    );
    const { service, repository } = makeService(messages, true, 2);

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 2, created: 2, limit: 2, hasMore: true, lastUid: 102 });
    expect(repository.cursor).toEqual({ uidValidity: 12345, lastUid: 102 });
    expect(repository.created).toHaveLength(2);
  });

  it('attaches a reply to the existing case thread instead of creating a new case', async () => {
    const EXISTING_CASE_ID = '77777777-7777-4777-8777-777777777777';
    const reply = makeMessage({
      uid: 104,
      messageId: 'reply-1@example.com',
      subject: 'Re: Solicitud de prueba',
      inReplyTo: '<root@example.com>',
      references: '<root@example.com>',
    });
    const { service, repository, storage } = makeService([reply]);
    repository.threadMap.set('<root@example.com>', EXISTING_CASE_ID);

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 1, created: 0, attached: 1, duplicates: 0 });
    expect(repository.created).toHaveLength(0);
    expect(repository.attached).toHaveLength(1);
    const attached = repository.attached[0];
    expect(attached?.caseId).toBe(EXISTING_CASE_ID);
    expect(attached?.rawPath).toBe(`${EXISTING_CASE_ID}/${attached?.emailId}.eml`);
    expect(storage.files.has(`${EXISTING_CASE_ID}/raw.eml`)).toBe(false);
    expect([...storage.files.keys()].every((key) => key.startsWith(`${EXISTING_CASE_ID}/`))).toBe(
      true,
    );
  });

  it('replaces embedded images and cid references with attachment URLs and shares blobs across emails', async () => {
    const logo = Buffer.from('logo-png');
    const firma = Buffer.from('firma-png');
    const inlineOnly = Buffer.from('inline-only-png');
    const firstMessage = makeMessage({
      uid: 108,
      messageId: 'assets-a@example.com',
      html:
        `<img src="data:image/png;base64,${logo.toString('base64')}">` +
        '<img src="cid:firma@discol">',
      attachments: [
        { filename: 'logo.png', contentType: 'image/png', content: logo },
        {
          filename: 'firma.png',
          contentType: 'image/png',
          content: firma,
          contentId: '<firma@discol>',
        },
      ],
    });
    const secondMessage = makeMessage({
      uid: 109,
      messageId: 'assets-b@example.com',
      html:
        `<img src="data:image/png;base64,${inlineOnly.toString('base64')}">` +
        `<img src="data:image/png;base64,${logo.toString('base64')}">`,
      attachments: [{ filename: 'logo-otra-vez.png', contentType: 'image/png', content: logo }],
    });
    const { service, repository, storage } = makeService([firstMessage, secondMessage]);

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 2, created: 2, failed: 0 });
    const first = repository.created[0];
    const second = repository.created[1];
    expect(first?.attachments).toHaveLength(2);
    expect(second?.attachments).toHaveLength(2);
    expect(first?.attachments[0]?.storageKey).toBe(blobStorageKey(sha256Hex(logo)));
    expect(first?.attachments[0]?.storageKey).toBe(second?.attachments[0]?.storageKey);

    const firstHtml = storage.files.get(first?.bodyHtmlPath ?? '')?.toString('utf8') ?? '';
    expect(firstHtml).toContain(emailInlineAssetUrl(first?.attachments[0]?.id ?? ''));
    expect(firstHtml).toContain(emailInlineAssetUrl(first?.attachments[1]?.id ?? ''));
    expect(firstHtml).not.toContain('data:image');
    expect(firstHtml).not.toContain('cid:');

    const secondHtml = storage.files.get(second?.bodyHtmlPath ?? '')?.toString('utf8') ?? '';
    expect(secondHtml).toContain(emailInlineAssetUrl(second?.attachments[0]?.id ?? ''));
    expect(secondHtml).toContain(emailInlineAssetUrl(second?.attachments[1]?.id ?? ''));
    expect(second?.attachments[1]?.filename).toMatch(/^inline-[0-9a-f]{12}\.png$/);
    // 2 .eml + 2 .html + 3 blobs únicos (logo compartido, firma e imagen inline) = 7 archivos.
    expect(storage.files.size).toBe(7);
  });

  it('keeps a shared blob when cleaning up a failed transaction', async () => {
    const logo = Buffer.from('logo-compartido');
    const blobKey = blobStorageKey(sha256Hex(logo));
    const message = makeMessage({
      uid: 110,
      messageId: 'shared-fail@example.com',
      html: '<p>Fallará</p>',
      attachments: [{ filename: 'logo.png', contentType: 'image/png', content: logo }],
    });
    const { service, repository, storage } = makeService([message]);
    repository.extraReferencedKeys.add(blobKey);
    repository.createError = new Error('fallo de transacción');

    const result = await service.run(actor, {});

    expect(result).toMatchObject({ scanned: 1, created: 0, failed: 1 });
    expect([...storage.files.keys()]).toEqual([blobKey]);
  });

  it('rejects the run when IMAP is not configured', async () => {
    const { service } = makeService([], false);

    await expect(service.run(actor, {})).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
