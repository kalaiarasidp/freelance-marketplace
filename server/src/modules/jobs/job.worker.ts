/**
 * MongoDB Job Queue Worker — no Redis/BullMQ.
 *
 * Features:
 * - Atomic `findOneAndUpdate` claiming (safe with multiple concurrent workers)
 * - Lock expiration (`lockedUntil`) for crashed-worker recovery
 * - Exponential backoff with jitter up to `maxAttempts`, then `failed`
 * - Graceful shutdown (`stop()` waits for any in-flight job to finish)
 */
import { logger } from '../../config/logger';
import { IBackgroundJob } from './job.model';
import { EnqueueJobInput, jobRepository } from './job.repository';

export type JobHandler = (job: IBackgroundJob) => Promise<void>;

export interface JobWorkerOptions {
  pollIntervalMs?: number;
  lockDurationMs?: number;
  baseBackoffMs?: number;
  workerId?: string;
}

export function calculateBackoffMs(
  attempt: number,
  baseBackoffMs: number,
  randomFn: () => number = Math.random,
): number {
  const exp = baseBackoffMs * Math.pow(2, Math.max(0, attempt - 1));
  const jitter = Math.floor(randomFn() * baseBackoffMs);
  return exp + jitter;
}

export async function enqueue(input: EnqueueJobInput): Promise<IBackgroundJob> {
  return jobRepository.enqueue(input);
}

export class JobWorker {
  private readonly pollIntervalMs: number;
  private readonly lockDurationMs: number;
  private readonly baseBackoffMs: number;
  private readonly workerId: string;

  private stopping = false;
  private timer: NodeJS.Timeout | null = null;
  private activePromise: Promise<boolean> | null = null;

  constructor(
    private readonly handlers: Map<string, JobHandler>,
    options: JobWorkerOptions = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.lockDurationMs = options.lockDurationMs ?? 30_000;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.workerId = options.workerId ?? `worker-${process.pid}`;
  }

  /**
   * Claims and executes at most one job. Returns true if a job was claimed,
   * false if the queue had no due jobs.
   */
  async processOnce(now: Date = new Date()): Promise<boolean> {
    const run = async (): Promise<boolean> => {
      const job = await jobRepository.claimNextJob(now, this.lockDurationMs);
      if (!job) {
        return false;
      }

      const handler = this.handlers.get(job.type);
      if (!handler) {
        await jobRepository.markFailed(
          job._id.toString(),
          job.attempts,
          `No handler registered for job type '${job.type}'`,
        );
        return true;
      }

      try {
        await handler(job);
        await jobRepository.markCompleted(job._id.toString(), job.attempts);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (job.attempts >= job.maxAttempts) {
          await jobRepository.markFailed(job._id.toString(), job.attempts, message);
          logger.error(
            { jobId: job._id.toString(), type: job.type, attempts: job.attempts, err: message },
            'job permanently failed after maxAttempts',
          );
        } else {
          const delayMs = calculateBackoffMs(job.attempts, this.baseBackoffMs);
          const nextRunAt = new Date(Date.now() + delayMs);
          await jobRepository.markRetry(job._id.toString(), job.attempts, nextRunAt, message);
          logger.warn(
            { jobId: job._id.toString(), type: job.type, attempt: job.attempts, delayMs },
            'job failed; scheduled retry with exponential backoff',
          );
        }
      }

      return true;
    };

    const promise = run();
    this.activePromise = promise;
    try {
      return await promise;
    } finally {
      if (this.activePromise === promise) {
        this.activePromise = null;
      }
    }
  }

  start(): void {
    if (this.timer || this.stopping) return;
    this.stopping = false;
    logger.info({ workerId: this.workerId }, 'MongoDB job worker started');

    const tick = async (): Promise<void> => {
      if (this.stopping) return;
      try {
        // Drain due jobs quickly while keeping poll non-overlapping
        while (!this.stopping) {
          const processed = await this.processOnce();
          if (!processed) break;
        }
      } catch (err) {
        logger.error({ err, workerId: this.workerId }, 'worker poll error');
      }

      if (!this.stopping) {
        this.timer = setTimeout(() => {
          void tick();
        }, this.pollIntervalMs);
        this.timer.unref();
      }
    };

    this.timer = setTimeout(() => {
      void tick();
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  /**
   * Graceful shutdown: stops scheduling new polls and waits for any
   * currently executing job to finish.
   */
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.activePromise) {
      await this.activePromise;
    }
    logger.info({ workerId: this.workerId }, 'MongoDB job worker stopped');
  }
}
