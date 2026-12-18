/**
 * middleware/requestLogger.ts — stamps every request with a UUID and logs
 * start + finish with timing. The ID is propagated via AsyncLocalStorage so
 * every log line inside the request automatically includes it.
 *
 * Header convention:
 *   Incoming: X-Request-Id  (optional — if the client/proxy sends one, we reuse it)
 *   Outgoing: X-Request-Id  (always set so the caller can correlate)
 */
import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { requestStore, logger } from '../config/logger';

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  // Honour a forwarded ID from an upstream proxy; otherwise mint a new one.
  const requestId = (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
  res.setHeader('X-Request-Id', requestId);

  // AsyncLocalStorage.run() creates a new execution context.
  // Every async operation spawned by next() inherits this context,
  // so logger.mixin() can read requestId without it being passed explicitly.
  requestStore.run({ requestId }, () => {
    const startNs = process.hrtime.bigint();

    logger.info({ method: req.method, path: req.path, requestId }, 'request started');

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      logger.info(
        {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Math.round(durationMs),
        },
        'request completed',
      );
    });

    next();
  });
}
