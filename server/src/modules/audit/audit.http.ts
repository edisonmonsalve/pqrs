import type { Request } from 'express';
import type { AuditContext } from './audit.types.js';

const MAX_USER_AGENT_LENGTH = 512;

export function buildAuditContext(req: Request): AuditContext {
  const userAgent = req.header('user-agent');

  return {
    ip: req.ip ?? null,
    userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
    requestId: req.requestId,
  };
}
