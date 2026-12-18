/**
 * index.ts — entry point. Connects to MongoDB, starts HTTP + Socket.IO server,
 * and optionally runs the MongoDB job worker + daily cron in-process
 * (controlled by `env.RUN_WORKER_IN_PROCESS`).
 */
import { createServer } from 'http';
import { createApp } from './app';
import { connectDB, disconnectDB } from './config/db';
import { env } from './config/env';
import { logger } from './config/logger';
import { startAnalyticsCron, stopAnalyticsCron } from './modules/jobs/job.cron';
import { createDefaultJobHandlers } from './modules/jobs/job.handlers';
import { JobWorker } from './modules/jobs/job.worker';
import { setNotificationPushHandler } from './modules/notifications/notification.module';
import { createSocketServer } from './realtime/socketServer';

async function main(): Promise<void> {
  await connectDB();

  const app = createApp();
  const httpServer = createServer(app);
  const io = createSocketServer(httpServer);

  let worker: JobWorker | null = null;
  if (env.RUN_WORKER_IN_PROCESS) {
    worker = new JobWorker(createDefaultJobHandlers(), {
      pollIntervalMs: env.WORKER_POLL_INTERVAL_MS,
    });
    worker.start();
    startAnalyticsCron();
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'graceful shutdown initiated');
    stopAnalyticsCron();
    if (worker) {
      await worker.stop();
    }
    setNotificationPushHandler(null);
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    await io.close();
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  httpServer.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, runWorkerInProcess: env.RUN_WORKER_IN_PROCESS },
      'SkillBridge server started',
    );
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
