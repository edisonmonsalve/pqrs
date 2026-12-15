import type { ApiErrorCode } from '@pqr/shared';

export class AppError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function unauthorized(message = 'Debes iniciar sesión para continuar'): AppError {
  return new AppError('AUTH_REQUIRED', 401, message);
}

export function invalidCredentials(): AppError {
  return new AppError('AUTH_INVALID_CREDENTIALS', 401, 'Correo o contraseña incorrectos');
}

export function forbidden(message = 'No tienes permiso para realizar esta acción'): AppError {
  return new AppError('AUTH_FORBIDDEN', 403, message);
}

export function notFound(message = 'El recurso solicitado no existe'): AppError {
  return new AppError('NOT_FOUND', 404, message);
}

export function conflict(message: string): AppError {
  return new AppError('CONFLICT', 409, message);
}

export function validationError(message = 'Los datos enviados no son válidos'): AppError {
  return new AppError('VALIDATION_ERROR', 400, message);
}

export function rateLimited(message = 'Demasiadas solicitudes; inténtalo más tarde'): AppError {
  return new AppError('RATE_LIMITED', 429, message);
}

export function internalError(message = 'Ocurrió un error inesperado'): AppError {
  return new AppError('INTERNAL_ERROR', 500, message);
}
