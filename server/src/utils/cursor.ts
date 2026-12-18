/**
 * utils/cursor.ts — Opaque Base64url cursor encoding/decoding with Zod validation.
 * Prevents tampered or malformed cursors from crashing DB queries.
 */
import { ZodSchema } from 'zod';
import { HttpError } from './HttpError';

export function encodeCursor(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor<T>(raw: string, schema: ZodSchema<T>): T {
  try {
    const json = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    const result = schema.safeParse(parsed);
    if (!result.success) {
      throw new HttpError(400, 'Invalid pagination cursor');
    }
    return result.data;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Invalid pagination cursor');
  }
}
