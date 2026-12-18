/**
 * Standalone worker entry point (`npm run worker`).
 * Use when `RUN_WORKER_IN_PROCESS=false` on the API server to split background
 * job processing and cron scheduling into its own Node.js process.
 */
import { connectDB, disconnectDB } from './config/db';
import { env } from './config/env';
import { logger } from './config/logger';
import { startAnalyticsCron, stopAnalyticsCron } from './modules/jobs/job.cron';
import { createDefaultJobHandlers } from './modules/jobs/job.handlers';
import { JobWorker } from './modules/jobs/job.worker';

async function main(): Promise<void> {
  await connectDB();

  const worker = new JobWorker(createDefaultJobHandlers(), {
    pollIntervalMs: env.WORKER_POLL_INTERVAL_MS,
    workerId: `standalone-worker-${process.pid}`,
  });
  worker.start();
  startAnalyticsCron();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'worker graceful shutdown initiated');
    stopAnalyticsCron();
    await worker.stop();
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal worker startup error:', err);
  process.exit(1);
});
