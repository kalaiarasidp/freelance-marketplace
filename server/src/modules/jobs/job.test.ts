/**
 * MongoDB Job Queue & Handlers Integration Tests:
 * - Exponential backoff retry & move to `failed` after `maxAttempts`
 * - Crashed-worker recovery via expired `lockedUntil`
 * - Two concurrent workers never executing the same job
 * - Graceful shutdown (`stop()` waits for active in-flight job)
 * - Handler idempotency (running handlers twice produces no duplicate effects)
 * - Daily analytics cron helper & metrics verification
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Contract } from '../contracts/contract.model';
import { Payment } from '../payments/payment.model';
import { Profile } from '../profiles/profile.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { triggerDailyAnalyticsEnqueue } from './job.cron';
import {
  createDefaultJobHandlers,
  handleDailyAnalytics,
  handleNotifyMatchingFreelancers,
  handleNotifyProposalAccepted,
  handleSendMockEmail,
  JOB_TYPES,
} from './job.handlers';
import { BackgroundJob, IBackgroundJob } from './job.model';
import {
  DailyAnalytics,
  MockEmail,
  Notification,
  ProcessedEffect,
} from './jobEffects.model';
import { calculateBackoffMs, enqueue, JobHandler, JobWorker } from './job.worker';

let replset: MongoMemoryReplSet;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([
    User.init(),
    Profile.init(),
    Project.init(),
    Contract.init(),
    Payment.init(),
    BackgroundJob.init(),
    ProcessedEffect.init(),
    Notification.init(),
    MockEmail.init(),
    DailyAnalytics.init(),
  ]);
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await replset.stop();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key]!.deleteMany({});
  }
});

describe('MongoDB Job Queue — retry, crash recovery, concurrency & graceful shutdown', () => {
  it('retries failed jobs with exponential backoff + jitter and marks failed after maxAttempts', async () => {
    expect(calculateBackoffMs(1, 100, () => 0.5)).toBe(150); // 100*2^0 + 50
    expect(calculateBackoffMs(2, 100, () => 0.5)).toBe(250); // 100*2^1 + 50
    expect(calculateBackoffMs(3, 100, () => 0.5)).toBe(450); // 100*2^2 + 50

    const job = await enqueue({
      type: 'FLAKY_JOB',
      payload: { item: 1 },
      maxAttempts: 3,
    });

    let callCount = 0;
    const handlers = new Map<string, JobHandler>([
      [
        'FLAKY_JOB',
        async () => {
          callCount++;
          throw new Error(`boom #${callCount}`);
        },
      ],
    ]);

    const worker = new JobWorker(handlers, { baseBackoffMs: 500 });

    // Attempt 1 -> pending with future runAt
    await worker.processOnce(new Date());
    const after1 = await BackgroundJob.findById(job._id);
    expect(after1?.status).toBe('pending');
    expect(after1?.attempts).toBe(1);
    expect(after1?.lastError).toBe('boom #1');
    expect(after1!.runAt.getTime()).toBeGreaterThan(Date.now() + 200);

    // Attempt 2 (advance simulated clock past backoff) -> pending with larger backoff
    await worker.processOnce(new Date(Date.now() + 10_000));
    const after2 = await BackgroundJob.findById(job._id);
    expect(after2?.status).toBe('pending');
    expect(after2?.attempts).toBe(2);
    expect(after2?.lastError).toBe('boom #2');

    // Attempt 3 (hits maxAttempts = 3) -> permanently failed
    await worker.processOnce(new Date(Date.now() + 30_000));
    const after3 = await BackgroundJob.findById(job._id);
    expect(after3?.status).toBe('failed');
    expect(after3?.attempts).toBe(3);
    expect(after3?.lockedUntil).toBeNull();
    expect(after3?.lastError).toBe('boom #3');
    expect(callCount).toBe(3);
  });

  it('recovers a crashed-worker job whose lockedUntil has expired', async () => {
    const expiredTime = new Date(Date.now() - 60_000);
    const crashedJob = await BackgroundJob.create({
      type: 'RECOVERABLE_JOB',
      payload: { task: 'recover-me' },
      status: 'running',
      attempts: 1,
      maxAttempts: 3,
      runAt: expiredTime,
      lockedUntil: expiredTime, // lock expired 1 minute ago
    });

    let executedPayload: Record<string, unknown> | null = null;
    const handlers = new Map<string, JobHandler>([
      [
        'RECOVERABLE_JOB',
        async (job) => {
          executedPayload = job.payload;
        },
      ],
    ]);

    const recoveryWorker = new JobWorker(handlers);
    const claimed = await recoveryWorker.processOnce();
    expect(claimed).toBe(true);
    expect(executedPayload).toEqual({ task: 'recover-me' });

    const finished = await BackgroundJob.findById(crashedJob._id);
    expect(finished?.status).toBe('completed');
    expect(finished?.attempts).toBe(2);
    expect(finished?.lockedUntil).toBeNull();
  });

  it('ensures two concurrent workers NEVER run the same job', async () => {
    const totalJobs = 12;
    await Promise.all(
      Array.from({ length: totalJobs }, (_, i) =>
        enqueue({ type: 'RACE_JOB', payload: { index: i } }),
      ),
    );

    const executionCounts = new Map<string, number>();
    const handler: JobHandler = async (job) => {
      const id = job._id.toString();
      executionCounts.set(id, (executionCounts.get(id) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 10));
    };

    const worker1 = new JobWorker(new Map([['RACE_JOB', handler]]), { workerId: 'w1' });
    const worker2 = new JobWorker(new Map([['RACE_JOB', handler]]), { workerId: 'w2' });

    // Drain concurrently from both workers
    const drain = async (w: JobWorker) => {
      while (await w.processOnce()) {
        // continue until empty
      }
    };
    await Promise.all([drain(worker1), drain(worker2)]);

    expect(executionCounts.size).toBe(totalJobs);
    for (const count of executionCounts.values()) {
      expect(count).toBe(1);
    }
    expect(await BackgroundJob.countDocuments({ status: 'completed' })).toBe(totalJobs);
  });

  it('waits for an in-flight job to complete during graceful stop()', async () => {
    const job = await enqueue({ type: 'SLOW_JOB', payload: {} });

    let handlerStartedResolve!: () => void;
    const handlerStarted = new Promise<void>((r) => {
      handlerStartedResolve = r;
    });

    let completedFlag = false;
    const worker = new JobWorker(
      new Map([
        [
          'SLOW_JOB',
          async () => {
            handlerStartedResolve();
            await new Promise((r) => setTimeout(r, 80));
            completedFlag = true;
          },
        ],
      ]),
      { pollIntervalMs: 10 },
    );

    const activeRun = worker.processOnce();
    await handlerStarted;

    // Initiate graceful shutdown while SLOW_JOB is mid-flight
    await worker.stop();
    await activeRun;

    expect(completedFlag).toBe(true);
    const saved = await BackgroundJob.findById(job._id);
    expect(saved?.status).toBe('completed');
  });
});

describe('Idempotent Handlers & Daily Analytics Cron', () => {
  it('runs NOTIFY_PROPOSAL_ACCEPTED and SEND_MOCK_EMAIL twice without duplicate notifications or emails', async () => {
    const freelancer = await User.create({
      name: 'Ada Dev',
      email: 'ada@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    const client = await User.create({
      name: 'Client Co',
      email: 'client@example.com',
      password: 'Password123',
      role: 'client',
    });
    const project = await Project.create({
      clientId: client._id,
      title: 'Distributed Ledger Audit',
      description: 'Audit our MongoDB ledger transactions and tests.',
      requiredSkills: ['typescript', 'mongodb'],
      category: 'backend-api',
      budgetMinPaise: 300000,
      budgetMaxPaise: 500000,
      deadline: new Date(Date.now() + 10 * 86400_000),
      status: 'in_progress',
    });

    const proposalId = new mongoose.Types.ObjectId().toString();
    const fakeNotifyJob = {
      _id: new mongoose.Types.ObjectId(),
      type: JOB_TYPES.NOTIFY_PROPOSAL_ACCEPTED,
      payload: {
        proposalId,
        projectId: project._id.toString(),
        freelancerId: freelancer._id.toString(),
        agreedPaise: 400000,
      },
    } as unknown as IBackgroundJob;

    // Run handler TWICE directly to prove idempotency
    await handleNotifyProposalAccepted(fakeNotifyJob);
    await handleNotifyProposalAccepted(fakeNotifyJob);

    expect(await Notification.countDocuments({ userId: freelancer._id })).toBe(1);
    expect(await BackgroundJob.countDocuments({ type: JOB_TYPES.SEND_MOCK_EMAIL })).toBe(1);

    // Run SEND_MOCK_EMAIL handler twice as well
    const emailJob = (await BackgroundJob.findOne({ type: JOB_TYPES.SEND_MOCK_EMAIL }))!;
    await handleSendMockEmail(emailJob);
    await handleSendMockEmail(emailJob);

    expect(await MockEmail.countDocuments({ to: 'ada@example.com' })).toBe(1);
  });

  it('notifies matching freelancers for new projects idempotently', async () => {
    const matchingFl = await User.create({
      name: 'Match',
      email: 'match@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    const nonMatchingFl = await User.create({
      name: 'NoMatch',
      email: 'nomatch@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    const client = await User.create({
      name: 'Client',
      email: 'proj-cl@example.com',
      password: 'Password123',
      role: 'client',
    });

    await Profile.create([
      {
        userId: matchingFl._id,
        profileType: 'freelancer',
        freelancer: {
          skills: ['rust', 'docker'],
          ratePaise: 200000,
          availability: 'available',
          weeklyCapacityHours: 30,
          portfolioLinks: [],
        },
      },
      {
        userId: nonMatchingFl._id,
        profileType: 'freelancer',
        freelancer: {
          skills: ['figma', 'ui-ux'],
          ratePaise: 150000,
          availability: 'available',
          weeklyCapacityHours: 30,
          portfolioLinks: [],
        },
      },
    ]);

    const project = await Project.create({
      clientId: client._id,
      title: 'Rust CLI Tool',
      description: 'Build a fast Rust CLI packaged in Docker.',
      requiredSkills: ['rust'],
      category: 'backend-api',
      budgetMinPaise: 200000,
      budgetMaxPaise: 400000,
      deadline: new Date(Date.now() + 14 * 86400_000),
      status: 'open',
    });

    const job = {
      _id: new mongoose.Types.ObjectId(),
      type: JOB_TYPES.NOTIFY_MATCHING_FREELANCERS,
      payload: { projectId: project._id.toString() },
    } as unknown as IBackgroundJob;

    await handleNotifyMatchingFreelancers(job);
    await handleNotifyMatchingFreelancers(job); // duplicate run

    expect(await Notification.countDocuments({ userId: matchingFl._id })).toBe(1);
    expect(await Notification.countDocuments({ userId: nonMatchingFl._id })).toBe(0);
  });

  it('enqueues and computes daily analytics idempotently via cron helper + worker', async () => {
    const fixedDate = new Date('2026-11-26T00:00:00.000Z');
    const j1 = await triggerDailyAnalyticsEnqueue(fixedDate);
    const j2 = await triggerDailyAnalyticsEnqueue(fixedDate);
    expect(j1._id.toString()).toBe(j2._id.toString());

    const worker = new JobWorker(createDefaultJobHandlers());
    expect(await worker.processOnce()).toBe(true);

    // Running handler again does not create duplicate snapshots
    await handleDailyAnalytics(j1);
    expect(await DailyAnalytics.countDocuments({ dateKey: '2026-11-26' })).toBe(1);
  });
});
