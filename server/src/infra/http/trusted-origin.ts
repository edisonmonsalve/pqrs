import type { RequestHandler } from 'express';
import { env } from '../../config/env.js';
import { AppError } from './errors.js';

export const requireTrustedOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.header('origin');

  if (!origin) {
    next();
    return;
  }

  if (!env.CORS_ORIGINS.includes(origin)) {
    next(new AppError('AUTH_FORBIDDEN', 403, 'Origen no permitido'));
    return;
  }

  next();
};
