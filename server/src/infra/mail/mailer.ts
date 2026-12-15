import { createTransport, type Transporter } from 'nodemailer';

export interface OutgoingMail {
  /** Message-ID generado por la plataforma, con corchetes angulares. */
  messageId: string;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  attachments?: Array<{ filename: string; contentType: string; content: Buffer }>;
  /** Message-ID del último correo del hilo, si existe. */
  inReplyTo?: string;
  /** Cadena del hilo (raíz y último mensaje), si existe. */
  references?: string[];
}

export interface Mailer {
  readonly configured: boolean;
  /** Dominio para construir el Message-ID de los correos salientes. */
  readonly messageIdDomain: string;
  send(mail: OutgoingMail): Promise<void>;
}

export interface SmtpConfig {
  host: string | undefined;
  port: number;
  secure: boolean;
  user: string | undefined;
  password: string | undefined;
  /** Remitente, por ejemplo `Discol PQR <pqr@discolsas.com>`. */
  from: string | undefined;
}

function extractDomain(from: string | undefined): string | null {
  const match = from?.match(/@([^>\s]+)>?\s*$/);
  return match?.[1] ?? null;
}

export class SmtpMailer implements Mailer {
  readonly configured: boolean;
  readonly messageIdDomain: string;
  private readonly transporter: Transporter | null;
  private readonly from: string | undefined;

  constructor(config: SmtpConfig) {
    this.from = config.from;
    this.configured = Boolean(config.host && config.from);
    this.messageIdDomain = extractDomain(config.from) ?? 'localhost';
    this.transporter =
      this.configured && config.host
        ? createTransport({
            host: config.host,
            port: config.port,
            secure: config.secure,
            ...(config.user && config.password
              ? { auth: { user: config.user, pass: config.password } }
              : {}),
          })
        : null;
  }

  async send(mail: OutgoingMail): Promise<void> {
    if (!this.transporter || !this.from) {
      throw new Error('SMTP no configurado');
    }

    const info = await this.transporter.sendMail({
      from: this.from,
      replyTo: this.from,
      to: mail.to,
      ...(mail.cc.length > 0 ? { cc: mail.cc } : {}),
      subject: mail.subject,
      text: mail.text,
      ...(mail.attachments && mail.attachments.length > 0 ? { attachments: mail.attachments } : {}),
      messageId: mail.messageId,
      ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
      ...(mail.references && mail.references.length > 0 ? { references: mail.references } : {}),
    });

    if (!info.accepted || info.accepted.length === 0) {
      throw new Error('El servidor SMTP rechazó a todos los destinatarios');
    }
  }
}
