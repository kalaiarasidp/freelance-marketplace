/**
 * Global error handler — maps ZodError, HttpError, and unexpected errors into
 * the standard API error envelope with requestId and machine-readable code.
 */
import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { HttpError } from '../utils/HttpError';
import { env } from '../config/env';
import { requestStore, logger } from '../config/logger';

type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNPROCESSABLE'
  | 'TOO_MANY_REQUESTS'
  | 'INTERNAL_ERROR';

interface ErrorResponse {
  success: false;
  message: string;
  code: ErrorCode;
  requestId: string;
  details?: unknown;
}

function getRequestId(): string {
  return requestStore.getStore()?.requestId ?? 'unknown';
}

function statusToCode(status: number): ErrorCode {
  const map: Record<number, ErrorCode> = {
    400: 'VALIDATION_ERROR',
    401: 'UNAUTHORIZED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    422: 'UNPROCESSABLE',
    429: 'TOO_MANY_REQUESTS',
  };
  return map[status] ?? 'INTERNAL_ERROR';
}

export function errorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = getRequestId();

  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const body: ErrorResponse = {
      success: false,
      message: err.message,
      code: 'VALIDATION_ERROR',
      requestId,
    };
    res.status(status).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ErrorResponse = {
      success: false,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      requestId,
      details: err.flatten().fieldErrors,
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof HttpError) {
    const body: ErrorResponse = {
      success: false,
      message: err.message,
      code: statusToCode(err.statusCode),
      requestId,
    };
    res.status(err.statusCode).json(body);
    return;
  }

  logger.error({ err }, 'unhandled error');
  const body: ErrorResponse = {
    success: false,
    message: env.NODE_ENV === 'production' ? 'Internal server error' : String(err),
    code: 'INTERNAL_ERROR',
    requestId,
  };
  res.status(500).json(body);
}
