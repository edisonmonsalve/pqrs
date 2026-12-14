import { ImapFlow } from 'imapflow';
import { parseRawEmail } from './mail-parser.js';
import type { MailSource, ParsedInboundEmail } from './mail-ingest.types.js';

export interface ImapConfig {
  host?: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  mailboxEmail?: string;
}

/**
 * Adaptador IMAP real (imapflow). Provisional: un solo buzón configurado por
 * entorno y lectura de la carpeta INBOX con cursor UID. Sin credenciales,
 * `isConfigured` es false y el servicio responde 409 sin tocar la red.
 */
export class ImapFlowMailSource implements MailSource {
  readonly isConfigured: boolean;
  readonly mailboxEmail: string;

  constructor(private readonly config: ImapConfig) {
    this.isConfigured = Boolean(config.host && config.user && config.password);
    this.mailboxEmail = config.mailboxEmail ?? config.user ?? '';
  }

  private createClient(): ImapFlow {
    return new ImapFlow({
      host: this.config.host as string,
      port: this.config.port,
      secure: this.config.secure,
      auth: {
        user: this.config.user as string,
        pass: this.config.password as string,
      },
      logger: false,
    });
  }

  async getUidValidity(): Promise<number> {
    const client = this.createClient();
    await client.connect();
    try {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const mailbox = client.mailbox;
        return typeof mailbox === 'object' ? Number(mailbox.uidValidity ?? 0) : 0;
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
  }

  async listNewMessages(sinceUid: number, limit?: number): Promise<ParsedInboundEmail[]> {
    const client = this.createClient();
    await client.connect();
    try {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const range = sinceUid > 0 ? `${sinceUid + 1}:*` : '1:*';
        const messages: ParsedInboundEmail[] = [];

        for await (const message of client.fetch(range, {
          uid: true,
          envelope: true,
          internalDate: true,
          source: true,
        })) {
          if (!message.source) continue;
          const parsed = await parseRawEmail(
            Buffer.from(message.source),
            Number(message.uid),
            message.internalDate ? new Date(message.internalDate) : null,
          );
          messages.push(parsed);
          if (limit && messages.length >= limit) {
            break;
          }
        }

        messages.sort((a, b) => a.uid - b.uid);
        return messages;
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
  }
}
