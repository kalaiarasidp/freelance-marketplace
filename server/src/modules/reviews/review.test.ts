/**
 * Reviews & reputation module tests:
 * - Completed-contract prerequisite (409 when active)
 * - Strictly one review per party per contract + non-party rejection
 * - Pure Bayesian + delivery/cancellation/dispute reputation score
 * - Proves 1 five-star review never outranks 100 strong reviews
 */
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { JwtPayload } from '../../types';
import { AuditLog } from '../audit/auditLog.model';
import { Contract } from '../contracts/contract.model';
import { Dispute } from '../disputes/dispute.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { computeReputationScore } from './reputation';
import { Review } from './review.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([
    User.init(),
    Project.init(),
    Contract.init(),
    Review.init(),
    Dispute.init(),
    AuditLog.init(),
  ]);
  request = supertest(createApp({ authRateLimitMax: 100 }));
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

function signToken(sub: string, role: JwtPayload['role']): string {
  return jwt.sign({ sub, role }, env.JWT_SECRET, { expiresIn: '15m' });
}

async function seedContract(status: 'active' | 'completed') {
  const clientId = new mongoose.Types.ObjectId();
  const freelancerId = new mongoose.Types.ObjectId();
  const project = await Project.create({
    clientId,
    title: 'Reputation Test Project',
    description: 'Testing verified reviews and reputation scoring rules.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: 100000,
    budgetMaxPaise: 300000,
    deadline: new Date(Date.now() + 7 * 86400_000),
    status: status === 'completed' ? 'completed' : 'in_progress',
  });

  const contract = await Contract.create({
    projectId: project._id,
    clientId,
    freelancerId,
    agreedPaise: 200000,
    status,
    history: [
      {
        fromStatus: null,
        toStatus: 'active',
        changedBy: clientId,
        changedByRole: 'client',
        reason: 'Created',
        changedAt: new Date(),
      },
    ],
  });

  return { clientId, freelancerId, project, contract };
}

describe('Pure computeReputationScore()', () => {
  it('ensures a single 5-star review does NOT outrank 100 strong (4.8-avg) reviews', () => {
    const newcomer = computeReputationScore({
      avgRating: 5,
      reviewCount: 1,
      completedContracts: 1,
      onTimeDeliveries: 1,
      cancelledContracts: 0,
      totalContracts: 1,
      disputesLost: 0,
      disputesTotal: 0,
    });

    const veteran = computeReputationScore({
      avgRating: 4.8,
      reviewCount: 100,
      completedContracts: 100,
      onTimeDeliveries: 98,
      cancelledContracts: 0,
      totalContracts: 100,
      disputesLost: 0,
      disputesTotal: 0,
    });

    // Prior C=10, m=3.5 pulls 1x 5.0 down (~3.64 stars) while 100x 4.8 stays ~4.68
    expect(veteran.breakdown.bayesianRating).toBeGreaterThan(newcomer.breakdown.bayesianRating);
    expect(veteran.score100).toBeGreaterThan(newcomer.score100);
  });

  it('penalizes cancellations, lost disputes, and late deliveries', () => {
    const clean = computeReputationScore({
      avgRating: 4.8,
      reviewCount: 20,
      completedContracts: 20,
      onTimeDeliveries: 20,
      cancelledContracts: 0,
      totalContracts: 20,
      disputesLost: 0,
      disputesTotal: 0,
    });

    const troubled = computeReputationScore({
      avgRating: 4.8,
      reviewCount: 20,
      completedContracts: 20,
      onTimeDeliveries: 10,
      cancelledContracts: 5,
      totalContracts: 25,
      disputesLost: 2,
      disputesTotal: 2,
    });

    expect(clean.score100).toBeGreaterThan(troubled.score100);
    expect(troubled.breakdown.reliabilityComponent).toBeLessThan(clean.breakdown.reliabilityComponent);
    expect(troubled.breakdown.disputeComponent).toBeLessThan(clean.breakdown.disputeComponent);
    expect(troubled.breakdown.onTimeRate).toBeLessThan(clean.breakdown.onTimeRate);
  });
});

describe('Verified Reviews & Reputation API', () => {
  it('blocks reviews before contract completion (409)', async () => {
    const { clientId, contract } = await seedContract('active');
    const token = signToken(clientId.toString(), 'client');

    const res = await request
      .post(`/api/contracts/${contract._id.toString()}/reviews`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 5, comment: 'Trying too early', onTimeDelivery: true });

    expect(res.status).toBe(409);
  });

  it('allows one review per party after completion, rejects duplicates (409) and outsiders (403)', async () => {
    const { clientId, freelancerId, contract } = await seedContract('completed');
    const clientToken = signToken(clientId.toString(), 'client');
    const freelancerToken = signToken(freelancerId.toString(), 'freelancer');
    const outsiderToken = signToken(new mongoose.Types.ObjectId().toString(), 'client');
    const cid = contract._id.toString();

    const outsiderRes = await request
      .post(`/api/contracts/${cid}/reviews`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ rating: 1, comment: 'Not my contract at all', onTimeDelivery: false });
    expect(outsiderRes.status).toBe(403);

    const clientReview = await request
      .post(`/api/contracts/${cid}/reviews`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ rating: 5, comment: 'Delivered clean tested code.', onTimeDelivery: true });
    expect(clientReview.status).toBe(201);

    const dupClientReview = await request
      .post(`/api/contracts/${cid}/reviews`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ rating: 4, comment: 'Trying to review twice', onTimeDelivery: true });
    expect(dupClientReview.status).toBe(409);

    const freelancerReview = await request
      .post(`/api/contracts/${cid}/reviews`)
      .set('Authorization', `Bearer ${freelancerToken}`)
      .send({ rating: 5, comment: 'Clear requirements and prompt approvals.', onTimeDelivery: true });
    expect(freelancerReview.status).toBe(201);

    const repRes = await request
      .get(`/api/users/${freelancerId.toString()}/reputation`)
      .set('Authorization', `Bearer ${clientToken}`);
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.reviewCount).toBe(1);
    expect(repRes.body.data.reputation.score100).toBeGreaterThan(0);

    const auditEntries = await AuditLog.find({ entityType: 'review' });
    expect(auditEntries.length).toBe(2);
  });
});
