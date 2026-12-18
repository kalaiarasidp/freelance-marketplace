/**
 * Proposals module integration tests — covers every role/ownership permission
 * and every valid & invalid state-machine transition (409 on illegal transitions).
 */
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { RefreshToken } from '../auth/refreshToken.model';
import { Contract } from '../contracts/contract.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { Proposal } from './proposal.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([
    User.init(),
    RefreshToken.init(),
    Project.init(),
    Proposal.init(),
    Contract.init(),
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

async function registerUser(email: string, role: 'client' | 'freelancer') {
  const res = await request.post('/api/auth/register').send({
    name: `${role} user`,
    email,
    password: 'Password123',
    role,
  });
  return res.body.data as { accessToken: string; user: { _id: string } };
}

async function createOpenProject(clientToken: string) {
  const res = await request
    .post('/api/projects')
    .set('Authorization', `Bearer ${clientToken}`)
    .send({
      title: 'Build GraphQL Gateway',
      description: 'Need TypeScript GraphQL gateway with strict authorization checks.',
      requiredSkills: ['typescript', 'graphql', 'nodejs'],
      category: 'backend-api',
      budgetMinPaise: 400000,
      budgetMaxPaise: 800000,
      deadline: new Date(Date.now() + 20 * 86400_000).toISOString(),
    });
  return (res.body.data.project as { _id: string })._id;
}

const proposalPayload = {
  coverLetter: 'I have shipped multiple production GraphQL APIs in TypeScript.',
  bidPaise: 550000,
  estimatedDays: 12,
};

describe('Proposals — submission rules & permissions', () => {
  it('allows freelancer to submit once per open project, rejects duplicate (409) & client role (403)', async () => {
    const client = await registerUser('p-cl@example.com', 'client');
    const freelancer = await registerUser('p-fl@example.com', 'freelancer');
    const projectId = await createOpenProject(client.accessToken);

    // Client cannot submit a proposal
    const clSubmit = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send(proposalPayload);
    expect(clSubmit.status).toBe(403);

    // Freelancer submits -> 201
    const flSubmit = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send(proposalPayload);
    expect(flSubmit.status).toBe(201);
    expect(flSubmit.body.data.proposal.status).toBe('pending');

    // Second proposal on same project -> 409 CONFLICT
    const dup = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send(proposalPayload);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('CONFLICT');
  });

  it('blocks submitting on own project (403) and on closed project (409)', async () => {
    const client = await registerUser('own-cl@example.com', 'client');
    const freelancer = await registerUser('fl-closed@example.com', 'freelancer');
    const projectId = await createOpenProject(client.accessToken);

    // Simulate a token with freelancer role whose sub matches project.clientId
    const forgedOwnToken = jwt.sign(
      { sub: client.user._id, role: 'freelancer' },
      env.JWT_SECRET,
      { expiresIn: '15m' },
    );
    const ownRes = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${forgedOwnToken}`)
      .send(proposalPayload);
    expect(ownRes.status).toBe(403);

    // Close project, then freelancer tries to submit -> 409
    await request
      .patch(`/api/projects/${projectId}/close`)
      .set('Authorization', `Bearer ${client.accessToken}`);

    const closedRes = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send(proposalPayload);
    expect(closedRes.status).toBe(409);
  });

  it('scopes visibility: client sees only own project proposals, freelancer sees only own', async () => {
    const client1 = await registerUser('vis-cl1@example.com', 'client');
    const client2 = await registerUser('vis-cl2@example.com', 'client');
    const fl1 = await registerUser('vis-fl1@example.com', 'freelancer');
    const fl2 = await registerUser('vis-fl2@example.com', 'freelancer');

    const p1 = await createOpenProject(client1.accessToken);
    const p2 = await createOpenProject(client2.accessToken);

    const sub1 = await request
      .post(`/api/projects/${p1}/proposals`)
      .set('Authorization', `Bearer ${fl1.accessToken}`)
      .send(proposalPayload);
    const proposal1Id = (sub1.body.data.proposal as { _id: string })._id;

    await request
      .post(`/api/projects/${p2}/proposals`)
      .set('Authorization', `Bearer ${fl2.accessToken}`)
      .send(proposalPayload);

    // Client 1 sees p1 proposals; blocked from p2 proposals (403)
    const c1Own = await request
      .get(`/api/projects/${p1}/proposals`)
      .set('Authorization', `Bearer ${client1.accessToken}`);
    expect(c1Own.status).toBe(200);
    expect(c1Own.body.data.proposals).toHaveLength(1);

    const c1Other = await request
      .get(`/api/projects/${p2}/proposals`)
      .set('Authorization', `Bearer ${client1.accessToken}`);
    expect(c1Other.status).toBe(403);

    // Freelancer cannot hit project proposals list (403)
    const flProjectList = await request
      .get(`/api/projects/${p1}/proposals`)
      .set('Authorization', `Bearer ${fl1.accessToken}`);
    expect(flProjectList.status).toBe(403);

    // /mine returns only caller's proposals
    const fl1Mine = await request
      .get('/api/proposals/mine')
      .set('Authorization', `Bearer ${fl1.accessToken}`);
    expect(fl1Mine.status).toBe(200);
    expect(fl1Mine.body.data.proposals).toHaveLength(1);
    expect(fl1Mine.body.data.proposals[0].projectId).toBe(p1);

    // Non-participant cannot GET /api/proposals/:id
    expect(
      (
        await request
          .get(`/api/proposals/${proposal1Id}`)
          .set('Authorization', `Bearer ${fl2.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .get(`/api/proposals/${proposal1Id}`)
          .set('Authorization', `Bearer ${client2.accessToken}`)
      ).status,
    ).toBe(403);
  });
});

describe('Proposals — edit, state machine transitions & permissions', () => {
  it('allows pending edit by owning freelancer only, blocks once shortlisted, rejects invalid transitions with 409', async () => {
    const client = await registerUser('sm-cl@example.com', 'client');
    const otherClient = await registerUser('sm-cl2@example.com', 'client');
    const fl = await registerUser('sm-fl@example.com', 'freelancer');
    const otherFl = await registerUser('sm-fl2@example.com', 'freelancer');
    const projectId = await createOpenProject(client.accessToken);

    const created = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${fl.accessToken}`)
      .send(proposalPayload);
    const id = (created.body.data.proposal as { _id: string })._id;

    // Other freelancer cannot edit or withdraw (403)
    expect(
      (
        await request
          .patch(`/api/proposals/${id}`)
          .set('Authorization', `Bearer ${otherFl.accessToken}`)
          .send({ bidPaise: 100000 })
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/withdraw`)
          .set('Authorization', `Bearer ${otherFl.accessToken}`)
      ).status,
    ).toBe(403);

    // Owner edits while pending -> 200
    const editRes = await request
      .patch(`/api/proposals/${id}`)
      .set('Authorization', `Bearer ${fl.accessToken}`)
      .send({ bidPaise: 500000 });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.proposal.bidPaise).toBe(500000);

    // Non-owning client and freelancer cannot shortlist/reject (403)
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/shortlist`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/shortlist`)
          .set('Authorization', `Bearer ${fl.accessToken}`)
      ).status,
    ).toBe(403);

    // Owning client shortlists (pending -> shortlisted) -> 200
    const shortlistRes = await request
      .patch(`/api/proposals/${id}/shortlist`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(shortlistRes.status).toBe(200);
    expect(shortlistRes.body.data.proposal.status).toBe('shortlisted');

    // Editing once shortlisted -> 409 CONFLICT
    const editAfterShortlist = await request
      .patch(`/api/proposals/${id}`)
      .set('Authorization', `Bearer ${fl.accessToken}`)
      .send({ bidPaise: 999999 });
    expect(editAfterShortlist.status).toBe(409);

    // Shortlisting again (shortlisted -> shortlisted) -> 409 CONFLICT
    const doubleShortlist = await request
      .patch(`/api/proposals/${id}/shortlist`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(doubleShortlist.status).toBe(409);

    // Owning client rejects (shortlisted -> rejected) -> 200
    const rejectRes = await request
      .patch(`/api/proposals/${id}/reject`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.proposal.status).toBe('rejected');

    // Terminal state: withdraw, shortlist, or reject after rejected -> all 409 CONFLICT
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/withdraw`)
          .set('Authorization', `Bearer ${fl.accessToken}`)
      ).status,
    ).toBe(409);
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/shortlist`)
          .set('Authorization', `Bearer ${client.accessToken}`)
      ).status,
    ).toBe(409);
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/reject`)
          .set('Authorization', `Bearer ${client.accessToken}`)
      ).status,
    ).toBe(409);
  });

  it('allows pending -> withdrawn and blocks subsequent reject/shortlist with 409', async () => {
    const client = await registerUser('wd-cl@example.com', 'client');
    const fl = await registerUser('wd-fl@example.com', 'freelancer');
    const projectId = await createOpenProject(client.accessToken);

    const created = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${fl.accessToken}`)
      .send(proposalPayload);
    const id = (created.body.data.proposal as { _id: string })._id;

    const wdRes = await request
      .patch(`/api/proposals/${id}/withdraw`)
      .set('Authorization', `Bearer ${fl.accessToken}`);
    expect(wdRes.status).toBe(200);
    expect(wdRes.body.data.proposal.status).toBe('withdrawn');

    expect(
      (
        await request
          .patch(`/api/proposals/${id}/reject`)
          .set('Authorization', `Bearer ${client.accessToken}`)
      ).status,
    ).toBe(409);
    expect(
      (
        await request
          .patch(`/api/proposals/${id}/shortlist`)
          .set('Authorization', `Bearer ${client.accessToken}`)
      ).status,
    ).toBe(409);
  });
});

describe('Proposals — transactional acceptance & 20-way concurrency race', () => {
  it('accepts chosen proposal, auto-rejects others, moves project in_progress, creates contract, and checks ownership', async () => {
    const owner = await registerUser('acc-cl@example.com', 'client');
    const otherClient = await registerUser('acc-other@example.com', 'client');
    const fl1 = await registerUser('acc-fl1@example.com', 'freelancer');
    const fl2 = await registerUser('acc-fl2@example.com', 'freelancer');
    const projectId = await createOpenProject(owner.accessToken);

    const p1Res = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${fl1.accessToken}`)
      .send(proposalPayload);
    const p2Res = await request
      .post(`/api/projects/${projectId}/proposals`)
      .set('Authorization', `Bearer ${fl2.accessToken}`)
      .send({ ...proposalPayload, bidPaise: 500000 });

    const p1Id = (p1Res.body.data.proposal as { _id: string })._id;
    const p2Id = (p2Res.body.data.proposal as { _id: string })._id;

    // Non-owner client and freelancer cannot accept (403)
    expect(
      (
        await request
          .patch(`/api/proposals/${p1Id}/accept`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .patch(`/api/proposals/${p1Id}/accept`)
          .set('Authorization', `Bearer ${fl1.accessToken}`)
      ).status,
    ).toBe(403);

    // Owning client accepts p1 -> 200
    const acceptRes = await request
      .patch(`/api/proposals/${p1Id}/accept`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.proposal.status).toBe('accepted');
    expect(acceptRes.body.data.contract.status).toBe('active');
    expect(acceptRes.body.data.contract.agreedPaise).toBe(550000);
    expect(acceptRes.body.data.contract.history).toHaveLength(1);

    const updatedProject = await Project.findById(projectId);
    expect(updatedProject?.status).toBe('in_progress');

    const rejectedOther = await Proposal.findById(p2Id);
    expect(rejectedOther?.status).toBe('rejected');
  });

  it('handles 20 simultaneous accept requests: exactly 1 succeeds (200), 19 get 409, and 1 contract exists', async () => {
    const owner = await registerUser('race-cl@example.com', 'client');
    const projectId = await createOpenProject(owner.accessToken);

    // Create 20 proposals from 20 distinct freelancers on the same project
    const freelancerIds = Array.from({ length: 20 }, () => new mongoose.Types.ObjectId());
    const proposals = await Proposal.insertMany(
      freelancerIds.map((freelancerId, idx) => ({
        projectId,
        freelancerId,
        coverLetter: `Concurrent proposal #${idx + 1} with plenty of detail.`,
        bidPaise: 400000 + idx * 1000,
        estimatedDays: 10,
        status: 'pending',
      })),
    );

    const responses = await Promise.all(
      proposals.map((p) =>
        request
          .patch(`/api/proposals/${p._id.toString()}/accept`)
          .set('Authorization', `Bearer ${owner.accessToken}`),
      ),
    );

    const okResponses = responses.filter((r) => r.status === 200);
    const conflictResponses = responses.filter((r) => r.status === 409);

    expect(okResponses).toHaveLength(1);
    expect(conflictResponses).toHaveLength(19);
    expect(responses.every((r) => r.status === 200 || r.status === 409)).toBe(true);

    expect(await Contract.countDocuments({ projectId })).toBe(1);
    expect(await Proposal.countDocuments({ projectId, status: 'accepted' })).toBe(1);
    expect(await Proposal.countDocuments({ projectId, status: 'rejected' })).toBe(19);

    const finalProject = await Project.findById(projectId);
    expect(finalProject?.status).toBe('in_progress');
  });

  it('enforces one accepted proposal and one active contract per project at the DB unique partial index level', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const clientId = new mongoose.Types.ObjectId();
    const fl1 = new mongoose.Types.ObjectId();
    const fl2 = new mongoose.Types.ObjectId();

    await Proposal.create({
      projectId,
      freelancerId: fl1,
      coverLetter: 'First accepted proposal directly in DB.',
      bidPaise: 300000,
      estimatedDays: 7,
      status: 'accepted',
    });

    await expect(
      Proposal.create({
        projectId,
        freelancerId: fl2,
        coverLetter: 'Second accepted proposal violating DB partial index.',
        bidPaise: 320000,
        estimatedDays: 8,
        status: 'accepted',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    await Contract.create({
      projectId,
      clientId,
      freelancerId: fl1,
      agreedPaise: 300000,
      status: 'active',
    });

    await expect(
      Contract.create({
        projectId,
        clientId,
        freelancerId: fl2,
        agreedPaise: 320000,
        status: 'active',
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });
});
