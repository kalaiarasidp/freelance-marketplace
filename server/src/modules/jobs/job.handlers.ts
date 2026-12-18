/**
 * Idempotent background job handlers:
 * - NOTIFY_PROPOSAL_ACCEPTED
 * - SEND_MOCK_EMAIL
 * - NOTIFY_MATCHING_FREELANCERS
 * - DAILY_ANALYTICS
 *
 * Idempotency pattern: every side effect checks/records a unique processed key
 * in `processedJobEffects` (and/or unique `dedupKey` on target collections) so
 * running a handler twice produces the exact same state as running it once.
 */
import { logger } from '../../config/logger';
import { isMongoDuplicateKeyError } from '../../utils/runInTransaction';
import { Contract } from '../contracts/contract.model';
import { emitNotificationPush } from '../notifications/notification.module';
import { Payment } from '../payments/payment.model';
import { Profile } from '../profiles/profile.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { IBackgroundJob } from './job.model';
import { jobRepository } from './job.repository';
import {
  DailyAnalytics,
  MockEmail,
  Notification,
  ProcessedEffect,
} from './jobEffects.model';
import { JobHandler } from './job.worker';

export const JOB_TYPES = {
  NOTIFY_PROPOSAL_ACCEPTED: 'NOTIFY_PROPOSAL_ACCEPTED',
  SEND_MOCK_EMAIL: 'SEND_MOCK_EMAIL',
  NOTIFY_MATCHING_FREELANCERS: 'NOTIFY_MATCHING_FREELANCERS',
  DAILY_ANALYTICS: 'DAILY_ANALYTICS',
} as const;

/**
 * Ensures `fn` runs at most once for a given `processedKey`.
 * If `fn` throws, the key is NOT marked processed, allowing safe retries.
 */
export async function runIdempotently(
  processedKey: string,
  handlerType: string,
  fn: () => Promise<void>,
): Promise<boolean> {
  const alreadyProcessed = await ProcessedEffect.exists({ key: processedKey });
  if (alreadyProcessed) {
    return false;
  }

  await fn();

  try {
    await ProcessedEffect.create({ key: processedKey, handlerType });
  } catch (err) {
    if (!isMongoDuplicateKeyError(err)) {
      throw err;
    }
  }
  return true;
}

export async function handleNotifyProposalAccepted(job: IBackgroundJob): Promise<void> {
  const { proposalId, projectId, freelancerId, agreedPaise } = job.payload as {
    proposalId: string;
    projectId: string;
    freelancerId: string;
    agreedPaise: number;
  };

  const processedKey = `notify:proposal-accepted:${proposalId}`;

  await runIdempotently(processedKey, JOB_TYPES.NOTIFY_PROPOSAL_ACCEPTED, async () => {
    const [freelancer, project] = await Promise.all([
      User.findById(freelancerId).select('email name'),
      Project.findById(projectId).select('title'),
    ]);
    if (!freelancer) return;

    const projectTitle = project?.title ?? 'your project';
    const notifKey = `notif:proposal-accepted:${proposalId}:${freelancerId}`;

    try {
      const createdNotif = await Notification.create({
        userId: freelancerId,
        type: 'PROPOSAL_ACCEPTED',
        title: 'Proposal Accepted',
        body: `Your proposal for "${projectTitle}" (${agreedPaise} paise) was accepted.`,
        dedupKey: notifKey,
        metadata: { proposalId, projectId, agreedPaise },
      });
      emitNotificationPush(freelancerId, createdNotif);
    } catch (err) {
      if (!isMongoDuplicateKeyError(err)) throw err;
    }

    await jobRepository.enqueue({
      type: JOB_TYPES.SEND_MOCK_EMAIL,
      idempotencyKey: `email:proposal-accepted:${proposalId}`,
      payload: {
        to: freelancer.email,
        subject: `Proposal accepted for ${projectTitle}`,
        body: `Hi ${freelancer.name}, your proposal was accepted and a contract is now active.`,
        dedupKey: `email:proposal-accepted:${proposalId}`,
      },
    });
  });
}

export async function handleSendMockEmail(job: IBackgroundJob): Promise<void> {
  const { to, subject, body, dedupKey } = job.payload as {
    to: string;
    subject: string;
    body: string;
    dedupKey: string;
  };

  const processedKey = `mock-email:${dedupKey}`;

  await runIdempotently(processedKey, JOB_TYPES.SEND_MOCK_EMAIL, async () => {
    try {
      await MockEmail.create({ to, subject, body, dedupKey });
      logger.info({ to, subject, dedupKey }, 'mock email sent');
    } catch (err) {
      if (!isMongoDuplicateKeyError(err)) throw err;
    }
  });
}

export async function handleNotifyMatchingFreelancers(job: IBackgroundJob): Promise<void> {
  const { projectId } = job.payload as { projectId: string };
  const processedKey = `notify:matching-freelancers:${projectId}`;

  await runIdempotently(processedKey, JOB_TYPES.NOTIFY_MATCHING_FREELANCERS, async () => {
    const project = await Project.findOne({ _id: projectId, deletedAt: null });
    if (!project || project.status !== 'open') return;

    const matchingProfiles = await Profile.find({
      profileType: 'freelancer',
      'freelancer.availability': { $ne: 'unavailable' },
      'freelancer.skills': { $in: project.requiredSkills },
    })
      .select('userId')
      .limit(100);

    if (matchingProfiles.length === 0) return;

    const ops = matchingProfiles.map((profile) => {
      const userIdStr = profile.userId.toString();
      const dedupKey = `notif:new-project:${projectId}:${userIdStr}`;
      return {
        updateOne: {
          filter: { dedupKey },
          update: {
            $setOnInsert: {
              userId: profile.userId,
              type: 'MATCHING_PROJECT',
              title: 'New Matching Project',
              body: `New project "${project.title}" matches your skills.`,
              dedupKey,
              metadata: { projectId },
              read: false,
            },
          },
          upsert: true,
        },
      };
    });

    await Notification.collection.bulkWrite(ops, { ordered: false });

    const createdNotifs = await Notification.find({
      dedupKey: { $in: matchingProfiles.map((p) => `notif:new-project:${projectId}:${p.userId.toString()}`) },
    });
    for (const notif of createdNotifs) {
      emitNotificationPush(notif.userId.toString(), notif);
    }
  });
}

export async function handleDailyAnalytics(job: IBackgroundJob): Promise<void> {
  const { dateKey } = job.payload as { dateKey: string };
  const processedKey = `analytics:daily:${dateKey}`;

  await runIdempotently(processedKey, JOB_TYPES.DAILY_ANALYTICS, async () => {
    const [totalUsers, openProjects, activeContracts, completedContracts, paymentAgg] =
      await Promise.all([
        User.countDocuments(),
        Project.countDocuments({ deletedAt: null, status: 'open' }),
        Contract.countDocuments({ status: 'active' }),
        Contract.countDocuments({ status: 'completed' }),
        Payment.aggregate<{ totalPaise: number }>([
          { $match: { status: 'succeeded' } },
          { $group: { _id: null, totalPaise: { $sum: '$amountPaise' } } },
        ]),
      ]);

    const succeededPaymentsPaise = paymentAgg[0]?.totalPaise ?? 0;

    await DailyAnalytics.findOneAndUpdate(
      { dateKey },
      {
        $setOnInsert: {
          dateKey,
          metrics: {
            totalUsers,
            openProjects,
            activeContracts,
            completedContracts,
            succeededPaymentsPaise,
          },
        },
      },
      { upsert: true, new: true },
    );
  });
}

export function createDefaultJobHandlers(): Map<string, JobHandler> {
  return new Map<string, JobHandler>([
    [JOB_TYPES.NOTIFY_PROPOSAL_ACCEPTED, handleNotifyProposalAccepted],
    [JOB_TYPES.SEND_MOCK_EMAIL, handleSendMockEmail],
    [JOB_TYPES.NOTIFY_MATCHING_FREELANCERS, handleNotifyMatchingFreelancers],
    [JOB_TYPES.DAILY_ANALYTICS, handleDailyAnalytics],
  ]);
}
