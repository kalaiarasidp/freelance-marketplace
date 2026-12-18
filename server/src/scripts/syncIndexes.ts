/**
 * Synchronizes all Mongoose schema indexes across every SkillBridge collection.
 * Run before deploying or starting production instances:
 *   npm run sync:indexes --workspace=server
 *   node server/dist/scripts/syncIndexes.js
 */
import { connectDB, disconnectDB } from '../config/db';
import { logger } from '../config/logger';
import { AuditLog } from '../modules/audit/auditLog.model';
import { RefreshToken } from '../modules/auth/refreshToken.model';
import { Contract } from '../modules/contracts/contract.model';
import { Gig } from '../modules/gigs/gig.model';
import { Dispute } from '../modules/disputes/dispute.model';
import { BackgroundJob } from '../modules/jobs/job.model';
import {
  DailyAnalytics,
  MockEmail,
  Notification,
  ProcessedEffect,
} from '../modules/jobs/jobEffects.model';
import { Message } from '../modules/messages/message.model';
import { Milestone } from '../modules/milestones/milestone.model';
import { IdempotencyKey } from '../modules/payments/idempotencyKey.model';
import { Payment } from '../modules/payments/payment.model';
import { DemoDeposit } from '../modules/payments/deposit.model';
import { PaymentEvent } from '../modules/payments/paymentEvent.model';
import { Profile } from '../modules/profiles/profile.model';
import { Project } from '../modules/projects/project.model';
import { Proposal } from '../modules/proposals/proposal.model';
import { Review } from '../modules/reviews/review.model';
import { Upload } from '../modules/uploads/upload.model';
import { User } from '../modules/users/user.model';

const MODELS = [
  Gig,
  User,
  RefreshToken,
  Profile,
  Project,
  Proposal,
  Contract,
  Milestone,
  Payment,
  DemoDeposit,
  PaymentEvent,
  IdempotencyKey,
  BackgroundJob,
  ProcessedEffect,
  Notification,
  MockEmail,
  DailyAnalytics,
  Message,
  Review,
  Dispute,
  Upload,
  AuditLog,
];

async function main(): Promise<void> {
  await connectDB();
  try {
    for (const m of MODELS) {
      await m.syncIndexes();
      logger.info({ model: m.modelName }, 'synced indexes');
    }
    logger.info({ modelCount: MODELS.length }, 'all MongoDB indexes synchronized');
  } finally {
    await disconnectDB();
  }
}

main().catch((err) => {
  logger.error({ err }, 'failed to synchronize MongoDB indexes');
  process.exit(1);
});
