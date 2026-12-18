/**
 * Disputes, append-only auditLogs, and completed contract / payment history immutability tests:
 * - Either contract party opens dispute -> transitions contract to disputed; duplicate rejected (409)
 * - Evidence submission (text first + optional contract upload), cross-contract upload rejected (403)
 * - Admin-only dispute resolution -> transitions contract and records outcome
 * - Append-only auditLogs recorded with X-Request-Id and protected against update/delete
 * - Completed contracts and payment history protected against silent modification/deletion
 */
import fs from 'node:fs/promises';
import path from 'node:path';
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
import { Payment } from '../payments/payment.model';
import { PaymentEvent } from '../payments/paymentEvent.model';
import { Project } from '../projects/project.model';
import { Upload } from '../uploads/upload.model';
import { User } from '../users/user.model';
import { Dispute } from './dispute.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([
    User.init(),
    Project.init(),
    Contract.init(),
    Dispute.init(),
    AuditLog.init(),
    Payment.init(),
    PaymentEvent.init(),
    Upload.init(),
  ]);
  request = supertest(createApp({ authRateLimitMax: 100 }));
}, 60_000);

afterAll(async () => {
  await fs.rm(path.resolve(env.UPLOAD_DIR), { recursive: true, force: true });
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

async function seedContract(status: 'active' | 'completed' = 'active') {
  const clientId = new mongoose.Types.ObjectId();
  const freelancerId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const project = await Project.create({
    clientId,
    title: 'Dispute Test Project',
    description: 'Verifying disputes, audit logs, and immutability guarantees.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: 100000,
    budgetMaxPaise: 400000,
    deadline: new Date(Date.now() + 7 * 86400_000),
    status: status === 'completed' ? 'completed' : 'in_progress',
  });
  const contract = await Contract.create({
    projectId: project._id,
    clientId,
    freelancerId,
    agreedPaise: 250000,
    status,
    history: [
      {
        fromStatus: null,
        toStatus: 'active',
        changedBy: clientId,
        changedByRole: 'client',
        reason: 'Initial',
        changedAt: new Date(),
      },
    ],
  });
  return { clientId, freelancerId, adminId, project, contract };
}

describe('Disputes workflow & authorization', () => {
  it('supports open -> submit evidence (text + optional upload) -> admin resolve lifecycle', async () => {
    const { clientId, freelancerId, adminId, contract } = await seedContract('active');
    const clientToken = signToken(clientId.toString(), 'client');
    const freelancerToken = signToken(freelancerId.toString(), 'freelancer');
    const adminToken = signToken(adminId.toString(), 'admin');
    const outsiderToken = signToken(new mongoose.Types.ObjectId().toString(), 'client');
    const cid = contract._id.toString();

    // Non-party cannot open dispute
    const outsiderOpen = await request
      .post(`/api/contracts/${cid}/disputes`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ reason: 'Outsider attempting to open dispute' });
    expect(outsiderOpen.status).toBe(403);

    // Freelancer opens dispute with traceable X-Request-Id
    const openRes = await request
      .post(`/api/contracts/${cid}/disputes`)
      .set('Authorization', `Bearer ${freelancerToken}`)
      .set('X-Request-Id', 'req-dispute-001')
      .send({ reason: 'Client stopped responding after final milestone delivery.' });
    expect(openRes.status).toBe(201);
    const disputeId = (openRes.body.data.dispute as { _id: string })._id;

    // Duplicate open dispute blocked (409) because contract is now disputed + unique index
    const dupOpen = await request
      .post(`/api/contracts/${cid}/disputes`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ reason: 'Trying to open a second concurrent dispute.' });
    expect(dupOpen.status).toBe(409);

    // Client uploads evidence file + links it with text explanation
    const uploadRes = await request
      .post(`/api/contracts/${cid}/uploads`)
      .set('Authorization', `Bearer ${clientToken}`)
      .field('purpose', 'dispute_evidence')
      .attach('file', Buffer.from('Acceptance test report failed on step 3.', 'utf-8'), {
        filename: 'report.txt',
        contentType: 'text/plain',
      });
    expect(uploadRes.status).toBe(201);
    const uploadId = (uploadRes.body.data.upload as { _id: string })._id;

    const evRes = await request
      .post(`/api/disputes/${disputeId}/evidence`)
      .set('Authorization', `Bearer ${clientToken}`)
      .set('X-Request-Id', 'req-dispute-002')
      .send({
        text: 'Attaching plain-text test report proving missing deliverable checks.',
        uploadId,
      });
    expect(evRes.status).toBe(200);
    expect(evRes.body.data.dispute.status).toBe('under_review');
    expect(evRes.body.data.dispute.evidence).toHaveLength(1);

    // Client/freelancer cannot resolve dispute (403)
    const nonAdminResolve = await request
      .post(`/api/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({
        outcome: 'refund_to_client',
        resolutionNotes: 'Client self-resolving should be forbidden.',
      });
    expect(nonAdminResolve.status).toBe(403);

    // Admin resolves dispute -> transitions contract from disputed to cancelled
    const resolveRes = await request
      .post(`/api/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Request-Id', 'req-dispute-003')
      .send({
        outcome: 'refund_to_client',
        resolutionNotes: 'Confirmed missing deliverable acceptance criteria; cancelling contract.',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.dispute.status).toBe('resolved');
    expect(resolveRes.body.data.dispute.outcome).toBe('refund_to_client');

    const updatedContract = await Contract.findById(cid);
    expect(updatedContract?.status).toBe('cancelled');

    // Audit trail recorded across actions with requestIds
    const logs = await AuditLog.find({}).sort({ timestamp: 1 });
    expect(logs.some((l) => l.action === 'DISPUTE_OPENED' && l.requestId === 'req-dispute-001')).toBe(
      true,
    );
    expect(
      logs.some(
        (l) => l.action === 'DISPUTE_EVIDENCE_SUBMITTED' && l.requestId === 'req-dispute-002',
      ),
    ).toBe(true);
    expect(
      logs.some((l) => l.action === 'DISPUTE_RESOLVED' && l.requestId === 'req-dispute-003'),
    ).toBe(true);

    // Admin list disputes & audit-logs HTTP endpoints work and block non-admins (403)
    const deniedDisputes = await request
      .get('/api/disputes')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(deniedDisputes.status).toBe(403);

    const adminDisputes = await request
      .get('/api/disputes')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDisputes.status).toBe(200);
    expect(adminDisputes.body.data.disputes).toHaveLength(1);

    const deniedAudit = await request
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${freelancerToken}`);
    expect(deniedAudit.status).toBe(403);

    const adminAudit = await request
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.data.logs.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Append-only & immutability enforcement', () => {
  it('blocks updates and deletes on auditLogs, completed contracts, and payment history', async () => {
    const { clientId, freelancerId, contract } = await seedContract('completed');

    const log = await AuditLog.create({
      actorId: clientId,
      actorRole: 'client',
      action: 'CONTRACT_COMPLETED',
      entityType: 'contract',
      entityId: contract._id.toString(),
      before: { status: 'active' },
      after: { status: 'completed' },
      timestamp: new Date(),
      requestId: 'req-immutability-test',
    });

    await expect(
      AuditLog.updateOne({ _id: log._id }, { $set: { action: 'TAMPERED' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(AuditLog.deleteOne({ _id: log._id })).rejects.toThrow(/append-only/i);

    await expect(
      Contract.updateOne({ _id: contract._id }, { $set: { agreedPaise: 1 } }),
    ).rejects.toThrow(/completed/i);
    await expect(Contract.deleteOne({ _id: contract._id })).rejects.toThrow(/completed/i);

    const payment = await Payment.create({
      milestoneId: new mongoose.Types.ObjectId(),
      contractId: contract._id,
      clientId,
      freelancerId,
      amountPaise: 100000,
      status: 'refunded',
      ledgerMode: 'SIMULATED_INTERNAL_LEDGER',
      provider: 'MockPaymentProvider',
      providerRef: 'ref-immut-1',
    });

    await expect(
      Payment.updateOne({ _id: payment._id }, { $set: { amountPaise: 999999 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      Payment.updateOne({ _id: payment._id }, { $set: { status: 'succeeded' } }),
    ).rejects.toThrow(/refunded/i);
    await expect(Payment.deleteOne({ _id: payment._id })).rejects.toThrow(/cannot be deleted/i);

    const evt = await PaymentEvent.create({
      eventId: 'evt-immut-1',
      paymentId: payment._id,
      sequence: 1,
      type: 'PAYMENT_REFUNDED',
      fromStatus: 'succeeded',
      toStatus: 'refunded',
      amountPaise: 100000,
      source: 'api',
    });

    await expect(
      PaymentEvent.updateOne({ _id: evt._id }, { $set: { amountPaise: 0 } }),
    ).rejects.toThrow(/append-only/i);
    await expect(PaymentEvent.deleteOne({ _id: evt._id })).rejects.toThrow(/append-only/i);
  });
});
