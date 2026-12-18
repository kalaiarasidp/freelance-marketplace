/**
 * config/logger.ts — Application-wide Pino logger with request-ID context.
 *
 * Design decisions:
 *
 * 1. AsyncLocalStorage: Node.js's built-in way to propagate context through
 *    async calls without threading it through every function signature.
 *    Think of it as a "thread-local variable" for async code.
 *    We store { requestId } here; every log line reads it automatically.
 *
 * 2. mixin(): called on every log statement. It injects the requestId from
 *    the current async context so we never have to pass it manually.
 *
 * 3. pino-pretty in development: structured JSON logs are machine-readable
 *    but hard for humans. pino-pretty formats them colorfully. Install it as
 *    a devDependency only — production always uses raw JSON for log shippers.
 */
import pino from 'pino';
import { AsyncLocalStorage } from 'async_hooks';
import { env } from './env';

export interface RequestStore {
  requestId: string;
}

/** Shared async-local storage. Import this in middleware to .run() or .getStore(). */
export const requestStore = new AsyncLocalStorage<RequestStore>();

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  // In dev, format logs for human readability.
  // In production, emit raw JSON (parseable by Datadog, CloudWatch, etc.).
  transport:
    env.NODE_ENV !== 'production'
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } }
      : undefined,
  // mixin runs on every log call and merges the returned object into the log entry.
  mixin() {
    const store = requestStore.getStore();
    return store ? { requestId: store.requestId } : {};
  },
  // Rename pino's default "msg" key to "message" to match our API error shape.
  messageKey: 'message',
});
