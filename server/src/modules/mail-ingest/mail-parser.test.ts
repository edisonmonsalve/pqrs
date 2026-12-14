import { describe, expect, it } from 'vitest';
import { parseRawEmail, sha256Hex } from './mail-parser.js';

const RAW = [
  'From: María Pérez <maria@example.com>',
  'To: pqr@discol.com',
  'Subject: Solicitud de prueba',
  'Message-ID: <test-1@example.com>',
  'Date: Fri, 02 Jan 2026 10:00:00 +0000',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="BOUNDARY"',
  '',
  '--BOUNDARY',
  'Content-Type: text/plain; charset="utf-8"',
  '',
  'Hola, necesito información de mi factura.',
  '',
  '--BOUNDARY',
  'Content-Type: text/plain; name="nota.txt"',
  'Content-Disposition: attachment; filename="nota.txt"',
  'Content-Transfer-Encoding: base64',
  '',
  'YWRqdW50byBkZSBwcnVlYmE=',
  '',
  '--BOUNDARY--',
  '',
].join('\r\n');

describe('parseRawEmail', () => {
  it('extracts headers, body and attachments from a raw MIME message', async () => {
    const parsed = await parseRawEmail(Buffer.from(RAW), 42, new Date('2026-01-02T10:05:00.000Z'));

    expect(parsed.uid).toBe(42);
    expect(parsed.messageId).toBe('<test-1@example.com>');
    expect(parsed.subject).toBe('Solicitud de prueba');
    expect(parsed.fromEmail).toBe('maria@example.com');
    expect(parsed.fromName).toBe('María Pérez');
    expect(parsed.to).toEqual(['pqr@discol.com']);
    expect(parsed.dateHeader?.toISOString()).toBe('2026-01-02T10:00:00.000Z');
    expect(parsed.text).toContain('necesito información de mi factura');
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0]?.filename).toBe('nota.txt');
    expect(parsed.attachments[0]?.content.toString()).toBe('adjunto de prueba');
    expect(parsed.raw.toString()).toContain('Message-ID');
  });

  it('hashes deterministically with sha256 hex', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
