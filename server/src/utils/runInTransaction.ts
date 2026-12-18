/**
 * utils/runInTransaction.ts — Executes a callback inside a MongoDB transaction
 * with bounded retries on TransientTransactionError and WriteConflict (112).
 *
 * Why a manual bounded loop instead of unbounded session.withTransaction():
 * - Guarantees we never retry infinitely under heavy contention.
 * - Immediately aborts and rethrows deterministic errors (4xx HttpError, 11000
 *   DuplicateKey from unique partial indexes) without wasting retries.
 * - Maps exhausted transient retries cleanly to 409 CONFLICT.
 */
import mongoose, { ClientSession } from 'mongoose';
import { HttpError } from './HttpError';

export interface TransactionOptions {
  maxRetries?: number;
}

interface MongoLikeError {
  code?: number;
  errorLabels?: string[];
  hasErrorLabel?: (label: string) => boolean;
}

function isRetryableTransactionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const mongoErr = err as MongoLikeError;
  if (mongoErr.code === 112) return true; // WriteConflict
  if (typeof mongoErr.hasErrorLabel === 'function') {
    if (
      mongoErr.hasErrorLabel('TransientTransactionError') ||
      mongoErr.hasErrorLabel('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }
  if (Array.isArray(mongoErr.errorLabels)) {
    return (
      mongoErr.errorLabels.includes('TransientTransactionError') ||
      mongoErr.errorLabels.includes('UnknownTransactionCommitResult')
    );
  }
  return false;
}

export function isMongoDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runInTransaction<T>(
  work: (session: ClientSession) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 5;
  const session = await mongoose.startSession();

  try {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      session.startTransaction();
      try {
        const result = await work(session);

        // Commit with bounded retry for UnknownTransactionCommitResult
        for (let commitAttempt = 1; commitAttempt <= 3; commitAttempt++) {
          try {
            await session.commitTransaction();
            return result;
          } catch (commitErr) {
            if (isRetryableTransactionError(commitErr) && commitAttempt < 3) {
              continue;
            }
            throw commitErr;
          }
        }
      } catch (err) {
        if (session.inTransaction()) {
          await session.abortTransaction().catch(() => undefined);
        }

        if (isRetryableTransactionError(err)) {
          if (attempt < maxRetries) {
            // Short jittered backoff to desynchronize contending requests
            const jitterMs = 10 + Math.floor(Math.random() * 25) * attempt;
            await sleep(jitterMs);
            continue;
          }
          throw new HttpError(
            409,
            'Resource was modified concurrently; please retry',
          );
        }

        throw err;
      }
    }

    throw new HttpError(409, 'Transaction retry limit exceeded');
  } finally {
    await session.endSession();
  }
}
