import type { Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';

function handler(message: string) {
  return (req: Request, res: Response) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message,
        requestId: req.requestId,
      },
    });
  };
}

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: handler('Demasiadas solicitudes; inténtalo más tarde'),
});

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: handler('Demasiados intentos de acceso; espera unos minutos'),
});
