/**
 * Daily analytics cron scheduler using `node-cron`.
 * Runs once per day at 00:00 UTC and enqueues an idempotent DAILY_ANALYTICS job.
 */
import cron, { ScheduledTask } from 'node-cron';
import { logger } from '../../config/logger';
import { JOB_TYPES } from './job.handlers';
import { IBackgroundJob } from './job.model';
import { jobRepository } from './job.repository';

let dailyTask: ScheduledTask | null = null;

export function getTodayDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export async function triggerDailyAnalyticsEnqueue(
  now: Date = new Date(),
): Promise<IBackgroundJob> {
  const dateKey = getTodayDateKey(now);
  return jobRepository.enqueue({
    type: JOB_TYPES.DAILY_ANALYTICS,
    idempotencyKey: `daily-analytics:${dateKey}`,
    payload: { dateKey },
  });
}

export function startAnalyticsCron(): ScheduledTask {
  if (dailyTask) return dailyTask;

  dailyTask = cron.schedule(
    '0 0 * * *',
    () => {
      void triggerDailyAnalyticsEnqueue().catch((err) => {
        logger.error({ err }, 'failed to enqueue daily analytics job');
      });
    },
    { timezone: 'UTC' },
  );

  logger.info('daily analytics cron scheduled (0 0 * * * UTC)');
  return dailyTask;
}

export function stopAnalyticsCron(): void {
  if (dailyTask) {
    dailyTask.stop();
    dailyTask = null;
  }
}
