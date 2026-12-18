/**
 * E2E backend launcher for Playwright.
 *
 * - Uses process.env.MONGODB_URI when provided (e.g. GitHub Actions MongoDB replica set).
 * - Otherwise boots an in-memory MongoMemoryReplSet so local `npx playwright test`
 *   works cleanly even without Docker Desktop running.
 */
import http from 'http';
import os from 'os';
import path from 'path';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';

async function main(): Promise<void> {
  let replSet: MongoMemoryReplSet | null = null;

  if (!process.env['MONGODB_URI']) {
    const { MongoMemoryReplSet: ReplSet } = await import('mongodb-memory-server');
    replSet = await ReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    process.env['MONGODB_URI'] = replSet.getUri('skillbridge_e2e');
  }

  process.env['NODE_ENV'] = process.env['NODE_ENV'] || 'test';
  process.env['PORT'] = process.env['PORT'] || '4000';
  process.env['JWT_SECRET'] = process.env['JWT_SECRET'] || 'e2e-test-jwt-secret-min-16-chars';
  process.env['WEBHOOK_SECRET'] =
    process.env['WEBHOOK_SECRET'] || 'e2e-test-webhook-secret-min-16-chars';
  process.env['CLIENT_ORIGIN'] =
    process.env['CLIENT_ORIGIN'] || 'http://localhost:5173,http://127.0.0.1:5173';
  process.env['COOKIE_SECURE'] = 'false';
  process.env['PAYMENT_MODE'] = 'simulated';
  process.env['TRUST_PROXY'] = '0';
  process.env['RUN_WORKER_IN_PROCESS'] = 'false';
  process.env['UPLOAD_DIR'] = path.join(os.tmpdir(), 'skillbridge-e2e-uploads');

  const [{ env }, { connectDB, disconnectDB }, { createApp }, { createSocketServer }] =
    await Promise.all([
      import('../server/src/config/env'),
      import('../server/src/config/db'),
      import('../server/src/app'),
      import('../server/src/realtime/socketServer'),
    ]);

  await connectDB(env.MONGODB_URI);

  // Ensure text & unique indexes exist on fresh DBs
  const [{ User }, { Project }, { Proposal }, { Contract }, { Milestone }, { Payment }] =
    await Promise.all([
      import('../server/src/modules/users/user.model'),
      import('../server/src/modules/projects/project.model'),
      import('../server/src/modules/proposals/proposal.model'),
      import('../server/src/modules/contracts/contract.model'),
      import('../server/src/modules/milestones/milestone.model'),
      import('../server/src/modules/payments/payment.model'),
    ]);
  await Promise.all([
    User.syncIndexes(),
    (await import('../server/src/modules/gigs/gig.model')).Gig.syncIndexes(),
    Project.syncIndexes(),
    Proposal.syncIndexes(),
    Contract.syncIndexes(),
    Milestone.syncIndexes(),
    Payment.syncIndexes(),
  ]);

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer);

  await new Promise<void>((resolve) => {
    httpServer.listen(env.PORT, '127.0.0.1', () => {
      process.stdout.write(`E2E API listening on http://127.0.0.1:${env.PORT}\n`);
      resolve();
    });
  });

  const shutdown = async () => {
    io.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await disconnectDB();
    if (replSet) {
      await replSet.stop();
    }
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Failed to start E2E API server:', err);
  process.exit(1);
});
