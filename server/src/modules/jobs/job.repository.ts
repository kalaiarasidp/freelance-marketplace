/**
 * Job queue repository — atomic job claiming and guarded state updates on MongoDB.
 */
import { ClientSession } from 'mongoose';
import { isMongoDuplicateKeyError } from '../../utils/runInTransaction';
import { BackgroundJob, IBackgroundJob } from './job.model';

export interface EnqueueJobInput {
  type: string;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  runAt?: Date;
  idempotencyKey?: string;
}

export const jobRepository = {
  async enqueue(
    input: EnqueueJobInput,
    session?: ClientSession,
  ): Promise<IBackgroundJob> {
    if (input.idempotencyKey) {
      const existing = await BackgroundJob.findOne({
        idempotencyKey: input.idempotencyKey,
      }).session(session ?? null);
      if (existing) {
        return existing;
      }
    }

    try {
      const job = new BackgroundJob({
        type: input.type,
        payload: input.payload,
        idempotencyKey: input.idempotencyKey,
        maxAttempts: input.maxAttempts ?? 3,
        runAt: input.runAt ?? new Date(),
        status: 'pending',
      });
      return await job.save({ session });
    } catch (err) {
      if (input.idempotencyKey && isMongoDuplicateKeyError(err)) {
        const existing = await BackgroundJob.findOne({
          idempotencyKey: input.idempotencyKey,
        }).session(session ?? null);
        if (existing) return existing;
      }
      throw err;
    }
  },

  /**
   * Atomically claims ONE eligible job:
   * - `pending` and `runAt <= now`, OR
   * - `running` with expired `lockedUntil <= now` (crashed-worker recovery)
   */
  async claimNextJob(now: Date, lockDurationMs: number): Promise<IBackgroundJob | null> {
    const lockedUntil = new Date(now.getTime() + lockDurationMs);

    return BackgroundJob.findOneAndUpdate(
      {
        $or: [
          { status: 'pending', runAt: { $lte: now } },
          { status: 'running', lockedUntil: { $lte: now } },
        ],
      },
      {
        $set: {
          status: 'running',
          lockedUntil,
        },
        $inc: { attempts: 1 },
      },
      {
        sort: { runAt: 1, _id: 1 },
        new: true,
      },
    );
  },

  /** Guarded by expectedAttempts so a stalled worker cannot overwrite a newer attempt. */
  async markCompleted(jobId: string, expectedAttempts: number): Promise<IBackgroundJob | null> {
    return BackgroundJob.findOneAndUpdate(
      { _id: jobId, status: 'running', attempts: expectedAttempts },
      { $set: { status: 'completed', lockedUntil: null, lastError: null } },
      { new: true },
    );
  },

  async markRetry(
    jobId: string,
    expectedAttempts: number,
    nextRunAt: Date,
    errorMessage: string,
  ): Promise<IBackgroundJob | null> {
    return BackgroundJob.findOneAndUpdate(
      { _id: jobId, status: 'running', attempts: expectedAttempts },
      {
        $set: {
          status: 'pending',
          runAt: nextRunAt,
          lockedUntil: null,
          lastError: errorMessage,
        },
      },
      { new: true },
    );
  },

  async markFailed(
    jobId: string,
    expectedAttempts: number,
    errorMessage: string,
  ): Promise<IBackgroundJob | null> {
    return BackgroundJob.findOneAndUpdate(
      { _id: jobId, status: 'running', attempts: expectedAttempts },
      {
        $set: {
          status: 'failed',
          lockedUntil: null,
          lastError: errorMessage,
        },
      },
      { new: true },
    );
  },
};
