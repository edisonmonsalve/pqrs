import { createHash } from 'node:crypto';
import { simpleParser, type AddressObject, type Attachment } from 'mailparser';
import type { ParsedAttachment, ParsedInboundEmail } from './mail-ingest.types.js';

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function firstAddress(address: AddressObject | AddressObject[] | undefined): {
  email: string;
  name: string | null;
} | null {
  const list = Array.isArray(address) ? address : address ? [address] : [];
  const first = list[0]?.value[0];
  if (!first?.address) return null;
  return { email: first.address.trim().toLowerCase(), name: first.name?.trim() || null };
}

function addressList(address: AddressObject | AddressObject[] | undefined): string[] {
  const list = Array.isArray(address) ? address : address ? [address] : [];
  return list
    .flatMap((entry) => entry.value.map((item) => item.address?.trim().toLowerCase()))
    .filter((email): email is string => Boolean(email));
}

function headerText(value: string | string[] | false | undefined): string | null {
  if (!value) return null;
  const text = Array.isArray(value) ? value.join(' ') : value;
  return text.trim() || null;
}

function mapAttachment(attachment: Attachment): ParsedAttachment {
  return {
    filename: attachment.filename?.trim() || 'adjunto-sin-nombre',
    contentType: attachment.contentType || 'application/octet-stream',
    content: attachment.content,
    contentId: attachment.cid ?? attachment.contentId ?? null,
  };
}

/** Parsea un correo crudo (.eml) con mailparser a la estructura común de ingesta. */
export async function parseRawEmail(
  raw: Buffer,
  uid: number,
  internalDate: Date | null = null,
): Promise<ParsedInboundEmail> {
  const parsed = await simpleParser(raw);
  const from = firstAddress(parsed.from);

  return {
    uid,
    messageId: parsed.messageId?.trim() || null,
    subject: parsed.subject?.trim() || null,
    fromEmail: from?.email ?? 'desconocido@localhost',
    fromName: from?.name ?? null,
    to: addressList(parsed.to),
    cc: addressList(parsed.cc),
    dateHeader: parsed.date ?? null,
    internalDate,
    text: parsed.text ?? null,
    html: typeof parsed.html === 'string' ? parsed.html : null,
    inReplyTo: headerText(parsed.inReplyTo),
    references: headerText(parsed.references),
    attachments: (parsed.attachments ?? []).map(mapAttachment),
    raw,
  };
}
