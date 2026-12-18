/**
 * Defense-in-depth NoSQL operator & prototype-pollution sanitization middleware.
 * Rejects `$`-prefixed MongoDB operator keys (e.g. `$ne`, `$gt`, `$where`),
 * dotted keys, and prototype-pollution keys (`__proto__`, `constructor`, `prototype`)
 * in `req.body`, `req.query`, and `req.params`. Leaves `req.rawBody` untouched for
 * HMAC webhook signature verification.
 */
import { NextFunction, Request, Response } from 'express';
import { HttpError } from '../utils/HttpError';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertSafeValue(value: unknown, path = 'input', depth = 0): void {
  if (depth > 20 || value === null || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertSafeValue(value[i], `${path}[${i}]`, depth + 1);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key)) {
      throw new HttpError(400, `Forbidden key '${key}' in ${path}`);
    }
    assertSafeValue(record[key], `${path}.${key}`, depth + 1);
  }
}

export function sanitizeInputMiddleware(req: Request, _res: Response, next: NextFunction): void {
  assertSafeValue(req.body, 'body');
  assertSafeValue(req.query, 'query');
  assertSafeValue(req.params, 'params');
  next();
}
