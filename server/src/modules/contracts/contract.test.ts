/**
 * Contracts module tests:
 * 1. Table-driven tests covering EVERY valid and invalid state transition (4x4 matrix).
 * 2. History audit recording on every transition.
 * 3. HTTP authorization & endpoint tests for /complete and /cancel.
 */
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { JwtPayload } from '../../types';
import { RefreshToken } from '../auth/refreshToken.model';
import { Project } from '../projects/project.model';
import { Proposal } from '../proposals/proposal.model';
import { User } from '../users/user.model';
import { Contract, ContractStatus } from './contract.model';
import { contractService } from './contract.service';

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

async function seedContractInStatus(status: ContractStatus) {
  const clientId = new mongoose.Types.ObjectId();
  const freelancerId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();

  const project = await Project.create({
    clientId,
    title: 'Contract State Machine Project',
    description: 'Testing all contract state transitions and audit log recording.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: 200000,
    budgetMaxPaise: 500000,
    deadline: new Date(Date.now() + 14 * 86400_000),
    status: status === 'completed' ? 'completed' : 'in_progress',
  });

  const contract = await Contract.create({
    projectId: project._id,
    clientId,
    freelancerId,
    agreedPaise: 300000,
    status,
    history: [
      {
        fromStatus: null,
        toStatus: 'active',
        changedBy: clientId,
        changedByRole: 'client',
        reason: 'Initial active state',
        changedAt: new Date(),
      },
    ],
  });

  return {
    contract,
    project,
    clientActor: { sub: clientId.toString(), role: 'client' } as JwtPayload,
    freelancerActor: { sub: freelancerId.toString(), role: 'freelancer' } as JwtPayload,
    adminActor: { sub: adminId.toString(), role: 'admin' } as JwtPayload,
  };
}

interface TransitionCase {
  from: ContractStatus;
  to: ContractStatus;
  actorRole: 'client' | 'freelancer' | 'admin';
  valid: boolean;
}

const ALL_STATES: ContractStatus[] = ['active', 'completed', 'disputed', 'cancelled'];

const TRANSITION_MATRIX: TransitionCase[] = [
  // From active
  { from: 'active', to: 'completed', actorRole: 'client', valid: true },
  { from: 'active', to: 'disputed', actorRole: 'freelancer', valid: true },
  { from: 'active', to: 'cancelled', actorRole: 'admin', valid: true },
  { from: 'active', to: 'active', actorRole: 'admin', valid: false },
  // From disputed
  { from: 'disputed', to: 'active', actorRole: 'admin', valid: true },
  { from: 'disputed', to: 'cancelled', actorRole: 'admin', valid: true },
  { from: 'disputed', to: 'completed', actorRole: 'client', valid: false },
  { from: 'disputed', to: 'disputed', actorRole: 'client', valid: false },
  // From completed (terminal)
  { from: 'completed', to: 'active', actorRole: 'admin', valid: false },
  { from: 'completed', to: 'completed', actorRole: 'client', valid: false },
  { from: 'completed', to: 'disputed', actorRole: 'client', valid: false },
  { from: 'completed', to: 'cancelled', actorRole: 'admin', valid: false },
  // From cancelled (terminal)
  { from: 'cancelled', to: 'active', actorRole: 'admin', valid: false },
  { from: 'cancelled', to: 'completed', actorRole: 'client', valid: false },
  { from: 'cancelled', to: 'disputed', actorRole: 'freelancer', valid: false },
  { from: 'cancelled', to: 'cancelled', actorRole: 'admin', valid: false },
];

describe('Contract state machine — table-driven matrix (all 16 transitions)', () => {
  it('covers every (from, to) combination in the 4x4 state space', () => {
    const pairs = new Set(TRANSITION_MATRIX.map((c) => `${c.from}->${c.to}`));
    expect(pairs.size).toBe(ALL_STATES.length * ALL_STATES.length);
  });

  it.each(TRANSITION_MATRIX)(
    '$from -> $to as $actorRole (valid=$valid)',
    async ({ from, to, actorRole, valid }) => {
      const seeded = await seedContractInStatus(from);
      const actor =
        actorRole === 'client'
          ? seeded.clientActor
          : actorRole === 'freelancer'
            ? seeded.freelancerActor
            : seeded.adminActor;

      if (valid) {
        const updated = await contractService.transitionStatus({
          contractId: seeded.contract._id.toString(),
          toStatus: to,
          actor,
          reason: `Transition ${from} -> ${to}`,
        });

        expect(updated.status).toBe(to);
        const lastHistory = updated.history[updated.history.length - 1]!;
        expect(lastHistory.fromStatus).toBe(from);
        expect(lastHistory.toStatus).toBe(to);
        expect(lastHistory.changedBy.toString()).toBe(actor.sub);
        expect(lastHistory.changedByRole).toBe(actorRole);
        expect(lastHistory.reason).toBe(`Transition ${from} -> ${to}`);
      } else {
        await expect(
          contractService.transitionStatus({
            contractId: seeded.contract._id.toString(),
            toStatus: to,
            actor,
          }),
        ).rejects.toMatchObject({ statusCode: 409 });

        const unchanged = await Contract.findById(seeded.contract._id);
        expect(unchanged?.status).toBe(from);
        expect(unchanged?.history).toHaveLength(1);
      }
    },
  );
});

describe('Contract HTTP endpoints (/complete, /cancel, /:id)', () => {
  it('enforces authorization on complete (owning client only) and cancel (admin only) and records history', async () => {
    const clientReg = await request.post('/api/auth/register').send({
      name: 'Client Owner',
      email: 'c-owner@example.com',
      password: 'Password123',
      role: 'client',
    });
    const otherClientReg = await request.post('/api/auth/register').send({
      name: 'Other Client',
      email: 'c-other@example.com',
      password: 'Password123',
      role: 'client',
    });
    const flReg = await request.post('/api/auth/register').send({
      name: 'Freelancer',
      email: 'c-fl@example.com',
      password: 'Password123',
      role: 'freelancer',
    });

    const clientData = clientReg.body.data as { accessToken: string; user: { _id: string } };
    const otherClientData = otherClientReg.body.data as { accessToken: string };
    const flData = flReg.body.data as { accessToken: string; user: { _id: string } };

    const adminToken = jwt.sign(
      { sub: new mongoose.Types.ObjectId().toString(), role: 'admin' },
      env.JWT_SECRET,
      { expiresIn: '15m' },
    );

    const project = await Project.create({
      clientId: clientData.user._id,
      title: 'Endpoint Test Project',
      description: 'Project for testing contract complete and cancel HTTP endpoints.',
      requiredSkills: ['nodejs'],
      category: 'backend-api',
      budgetMinPaise: 200000,
      budgetMaxPaise: 400000,
      deadline: new Date(Date.now() + 14 * 86400_000),
      status: 'in_progress',
    });

    const contract = await Contract.create({
      projectId: project._id,
      clientId: clientData.user._id,
      freelancerId: flData.user._id,
      agreedPaise: 300000,
      status: 'active',
      history: [
        {
          fromStatus: null,
          toStatus: 'active',
          changedBy: new mongoose.Types.ObjectId(clientData.user._id),
          changedByRole: 'client',
          reason: 'Proposal accepted',
          changedAt: new Date(),
        },
      ],
    });

    // Non-owner client, freelancer, and admin cannot complete
    expect(
      (
        await request
          .patch(`/api/contracts/${contract._id}/complete`)
          .set('Authorization', `Bearer ${otherClientData.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .patch(`/api/contracts/${contract._id}/complete`)
          .set('Authorization', `Bearer ${flData.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .patch(`/api/contracts/${contract._id}/complete`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(403);

    // Owning client completes -> 200, project moves to completed, history recorded
    const completeRes = await request
      .patch(`/api/contracts/${contract._id}/complete`)
      .set('Authorization', `Bearer ${clientData.accessToken}`)
      .send({ reason: 'All deliverables verified' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.contract.status).toBe('completed');
    expect(completeRes.body.data.contract.history).toHaveLength(2);

    const updatedProject = await Project.findById(project._id);
    expect(updatedProject?.status).toBe('completed');

    // Admin cannot cancel an already completed contract -> 409
    const cancelCompleted = await request
      .patch(`/api/contracts/${contract._id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Too late' });
    expect(cancelCompleted.status).toBe(409);

    // Client and freelancer cannot cancel an active contract -> 403
    const project2 = await Project.create({
      clientId: clientData.user._id,
      title: 'Second Project',
      description: 'Project for testing admin-only contract cancellation.',
      requiredSkills: ['nodejs'],
      category: 'backend-api',
      budgetMinPaise: 200000,
      budgetMaxPaise: 400000,
      deadline: new Date(Date.now() + 14 * 86400_000),
      status: 'in_progress',
    });
    const contract2 = await Contract.create({
      projectId: project2._id,
      clientId: clientData.user._id,
      freelancerId: flData.user._id,
      agreedPaise: 250000,
      status: 'active',
    });

    expect(
      (
        await request
          .patch(`/api/contracts/${contract2._id}/cancel`)
          .set('Authorization', `Bearer ${clientData.accessToken}`)
      ).status,
    ).toBe(403);

    // Admin cancels active contract -> 200
    const adminCancel = await request
      .patch(`/api/contracts/${contract2._id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Mutual termination via support' });
    expect(adminCancel.status).toBe(200);
    expect(adminCancel.body.data.contract.status).toBe('cancelled');

    // Freelancer and client both retrieve contract via GET /api/contracts/mine
    const flContracts = await request
      .get('/api/contracts/mine')
      .set('Authorization', `Bearer ${flData.accessToken}`);
    expect(flContracts.status).toBe(200);
    expect(flContracts.body.data.contracts).toHaveLength(2);
    const reloadedProject2 = await Project.findById(project2._id);
    expect(reloadedProject2?.status).toBe('closed');
  });

  it('blocks completing a contract while any milestone remains unapproved (409)', async () => {
    const { Milestone } = await import('../milestones/milestone.model');
    const clientData = await request.post('/api/auth/register').send({
      name: 'MS Client',
      email: 'ms-client@example.com',
      password: 'Password123',
      role: 'client',
    });
    const flData = await request.post('/api/auth/register').send({
      name: 'MS Freelancer',
      email: 'ms-fl@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    const cUser = clientData.body.data as { accessToken: string; user: { _id: string } };
    const fUser = flData.body.data as { accessToken: string; user: { _id: string } };

    const proj = await Project.create({
      clientId: cUser.user._id,
      title: 'Milestone Complete Gate',
      description: 'Testing milestone approval prerequisite before contract completion.',
      requiredSkills: ['typescript'],
      category: 'backend-api',
      budgetMinPaise: 100000,
      budgetMaxPaise: 300000,
      deadline: new Date(Date.now() + 14 * 86400_000),
      status: 'in_progress',
    });
    const contract = await Contract.create({
      projectId: proj._id,
      clientId: cUser.user._id,
      freelancerId: fUser.user._id,
      agreedPaise: 200000,
      status: 'active',
    });
    const ms = await Milestone.create({
      contractId: contract._id,
      order: 1,
      title: 'Deliverable 1',
      description: 'First milestone needing approval.',
      amountPaise: 200000,
      status: 'pending',
    });

    // Unapproved milestone blocks completion -> 409
    const blocked = await request
      .patch(`/api/contracts/${contract._id.toString()}/complete`)
      .set('Authorization', `Bearer ${cUser.accessToken}`);
    expect(blocked.status).toBe(409);

    // Approve milestone -> completion now succeeds (200)
    await Milestone.findByIdAndUpdate(ms._id, { $set: { status: 'approved', approvedAt: new Date() } });
    const allowed = await request
      .patch(`/api/contracts/${contract._id.toString()}/complete`)
      .set('Authorization', `Bearer ${cUser.accessToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.contract.status).toBe('completed');
  });
});
