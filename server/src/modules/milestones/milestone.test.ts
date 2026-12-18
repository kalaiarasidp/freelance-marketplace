/**
 * Milestones integration tests — amount-sum validation, invalid transition order,
 * revision loop, and role + ownership enforcement.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { RefreshToken } from '../auth/refreshToken.model';
import { Contract } from '../contracts/contract.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { Milestone } from './milestone.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([
    User.init(),
    RefreshToken.init(),
    Project.init(),
    Contract.init(),
    Milestone.init(),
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

async function setupContract(agreedPaise = 500000) {
  const clReg = await request.post('/api/auth/register').send({
    name: 'Client',
    email: `cl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'client',
  });
  const flReg = await request.post('/api/auth/register').send({
    name: 'Freelancer',
    email: `fl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'freelancer',
  });
  const otherClReg = await request.post('/api/auth/register').send({
    name: 'Other Client',
    email: `ocl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'client',
  });

  const client = clReg.body.data as { accessToken: string; user: { _id: string } };
  const freelancer = flReg.body.data as { accessToken: string; user: { _id: string } };
  const otherClient = otherClReg.body.data as { accessToken: string; user: { _id: string } };

  const project = await Project.create({
    clientId: client.user._id,
    title: 'Milestone Test Project',
    description: 'Testing milestone sum validation and state transitions.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: agreedPaise,
    budgetMaxPaise: agreedPaise,
    deadline: new Date(Date.now() + 14 * 86400_000),
    status: 'in_progress',
  });

  const contract = await Contract.create({
    projectId: project._id,
    clientId: client.user._id,
    freelancerId: freelancer.user._id,
    agreedPaise,
    status: 'active',
  });

  return { client, freelancer, otherClient, contract };
}

describe('Milestones — creation & amount-sum validation', () => {
  it('rejects milestones whose amounts do not sum to contract agreedPaise (422)', async () => {
    const { client, contract } = await setupContract(500000);

    const underRes = await request
      .post(`/api/contracts/${contract._id}/milestones`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({
        milestones: [
          { title: 'Phase 1', description: 'Initial phase deliverables', amountPaise: 200000 },
          { title: 'Phase 2', description: 'Final phase deliverables', amountPaise: 250000 },
        ],
      });
    expect(underRes.status).toBe(422);
    expect(underRes.body.code).toBe('UNPROCESSABLE');

    const overRes = await request
      .post(`/api/contracts/${contract._id}/milestones`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({
        milestones: [
          { title: 'Phase 1', description: 'Initial phase deliverables', amountPaise: 300000 },
          { title: 'Phase 2', description: 'Final phase deliverables', amountPaise: 300000 },
        ],
      });
    expect(overRes.status).toBe(422);
  });

  it('creates milestones when sum matches contract agreedPaise and blocks non-owner / freelancer (403)', async () => {
    const { client, freelancer, otherClient, contract } = await setupContract(500000);

    const payload = {
      milestones: [
        { title: 'Phase 1', description: 'Initial phase deliverables', amountPaise: 200000 },
        { title: 'Phase 2', description: 'Final phase deliverables', amountPaise: 300000 },
      ],
    };

    expect(
      (
        await request
          .post(`/api/contracts/${contract._id}/milestones`)
          .set('Authorization', `Bearer ${freelancer.accessToken}`)
          .send(payload)
      ).status,
    ).toBe(403);

    expect(
      (
        await request
          .post(`/api/contracts/${contract._id}/milestones`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
          .send(payload)
      ).status,
    ).toBe(403);

    const okRes = await request
      .post(`/api/contracts/${contract._id}/milestones`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send(payload);
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.milestones).toHaveLength(2);
    expect(okRes.body.data.milestones[0].order).toBe(1);
    expect(okRes.body.data.milestones[1].order).toBe(2);
  });
});

describe('Milestones — state machine order & ownership enforcement', () => {
  it('blocks invalid order (pending -> approve / request-revision -> 409) and allows submit -> revision -> resubmit -> approve', async () => {
    const { client, freelancer, otherClient, contract } = await setupContract(300000);

    const created = await request
      .post(`/api/contracts/${contract._id}/milestones`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({
        milestones: [
          { title: 'Full Delivery', description: 'Complete backend module', amountPaise: 300000 },
        ],
      });
    const mId = (created.body.data.milestones[0] as { _id: string })._id;

    // Invalid order: cannot approve or request revision while pending (409)
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/approve`)
          .set('Authorization', `Bearer ${client.accessToken}`)
      ).status,
    ).toBe(409);

    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/request-revision`)
          .set('Authorization', `Bearer ${client.accessToken}`)
          .send({ reason: 'Cannot revise unsubmitted work' })
      ).status,
    ).toBe(409);

    // Client cannot submit deliverable (403)
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/submit`)
          .set('Authorization', `Bearer ${client.accessToken}`)
          .send({ deliverableUrl: 'https://github.com/org/repo/pull/1' })
      ).status,
    ).toBe(403);

    // Assigned freelancer submits -> 200
    const sub1 = await request
      .patch(`/api/milestones/${mId}/submit`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send({ deliverableUrl: 'https://github.com/org/repo/pull/1', deliverableNotes: 'v1' });
    expect(sub1.status).toBe(200);
    expect(sub1.body.data.milestone.status).toBe('submitted');

    // Non-owner client and freelancer cannot approve (403)
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/approve`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/approve`)
          .set('Authorization', `Bearer ${freelancer.accessToken}`)
      ).status,
    ).toBe(403);

    // Owning client requests revision -> 200
    const rev = await request
      .patch(`/api/milestones/${mId}/request-revision`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({ reason: 'Add edge-case test for negative paise' });
    expect(rev.status).toBe(200);
    expect(rev.body.data.milestone.status).toBe('revision_requested');

    // Invalid order: cannot approve while revision_requested (409)
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/approve`)
          .set('Authorization', `Bearer ${client.accessToken}`)
      ).status,
    ).toBe(409);

    // Freelancer resubmits -> 200
    const sub2 = await request
      .patch(`/api/milestones/${mId}/submit`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send({ deliverableUrl: 'https://github.com/org/repo/pull/2', deliverableNotes: 'v2' });
    expect(sub2.status).toBe(200);
    expect(sub2.body.data.milestone.status).toBe('submitted');

    // Client approves -> 200 (terminal)
    const app = await request
      .patch(`/api/milestones/${mId}/approve`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(app.status).toBe(200);
    expect(app.body.data.milestone.status).toBe('approved');

    // Terminal state: cannot resubmit or request revision after approved (409)
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/submit`)
          .set('Authorization', `Bearer ${freelancer.accessToken}`)
          .send({ deliverableUrl: 'https://github.com/org/repo/pull/3' })
      ).status,
    ).toBe(409);
    expect(
      (
        await request
          .patch(`/api/milestones/${mId}/request-revision`)
          .set('Authorization', `Bearer ${client.accessToken}`)
          .send({ reason: 'Too late to revise' })
      ).status,
    ).toBe(409);
  });
});
