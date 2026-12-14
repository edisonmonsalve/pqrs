import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

export const requestContext: RequestHandler = (req, res, next) => {
  const providedId = req.header('x-request-id');
  const requestId =
    providedId !== undefined && /^[A-Za-z0-9._:-]{1,100}$/.test(providedId)
      ? providedId
      : randomUUID();

  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
};
