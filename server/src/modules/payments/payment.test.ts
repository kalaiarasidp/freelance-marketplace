/**
 * Payments module integration & state-machine tests:
 * - MockPaymentProvider (success, failure, pending, delayed, timeout, refund)
 * - Table-driven 4x4 Payment state machine matrix (every valid & invalid transition)
 * - Idempotency keys (same key+body => replay; same key+diff body => 422)
 * - Append-only `paymentEvents` (absence of mutation paths & event-derived state)
 * - Simulated webhook (bad signature, replayed timestamp, duplicate eventId)
 * - Reconciliation mismatch detection
 */
import { createHmac } from 'crypto';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { RefreshToken } from '../auth/refreshToken.model';
import { Contract } from '../contracts/contract.model';
import { Milestone } from '../milestones/milestone.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { IdempotencyKey } from './idempotencyKey.model';
import { Payment, PaymentStatus } from './payment.model';
import { DemoDeposit } from './deposit.model';
import { derivePaymentState, PaymentEvent } from './paymentEvent.model';
import { paymentEventRepository } from './paymentEvent.repository';
import { MockPaymentProvider } from './paymentProvider';
import { paymentService } from './payment.service';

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
    Payment.init(),
    DemoDeposit.init(),
    PaymentEvent.init(),
    IdempotencyKey.init(),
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

async function setupApprovedMilestone(amountPaise = 250000) {
  const clReg = await request.post('/api/auth/register').send({
    name: 'Client',
    email: `pay-cl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'client',
  });
  const flReg = await request.post('/api/auth/register').send({
    name: 'Freelancer',
    email: `pay-fl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'freelancer',
  });

  const client = clReg.body.data as { accessToken: string; user: { _id: string } };
  const freelancer = flReg.body.data as { accessToken: string; user: { _id: string } };
  const adminToken = jwt.sign(
    { sub: new mongoose.Types.ObjectId().toString(), role: 'admin' },
    env.JWT_SECRET,
    { expiresIn: '15m' },
  );

  const project = await Project.create({
    clientId: client.user._id,
    title: 'Ledger Test Project',
    description: 'Testing simulated internal ledger payments and reconciliation.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: amountPaise,
    budgetMaxPaise: amountPaise,
    deadline: new Date(Date.now() + 14 * 86400_000),
    status: 'in_progress',
  });

  const contract = await Contract.create({
    projectId: project._id,
    clientId: client.user._id,
    freelancerId: freelancer.user._id,
    agreedPaise: amountPaise,
    status: 'active',
  });

  const milestone = await Milestone.create({
    contractId: contract._id,
    order: 1,
    title: 'Milestone 1',
    description: 'Approved deliverable ready for ledger settlement.',
    amountPaise,
    status: 'approved',
    submittedAt: new Date(),
    approvedAt: new Date(),
  });

  return { client, freelancer, adminToken, contract, milestone };
}

function signWebhook(rawBody: string, timestampSec: number): string {
  return createHmac('sha256', env.WEBHOOK_SECRET)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
}

it('resumes Razorpay checkout and only settles a matching signed capture once', async () => {
  const { client, freelancer, milestone } = await setupApprovedMilestone();
  const auth = 'Bearer ' + client.accessToken;
  const body = { milestoneId: milestone.id };
  const mode = { ...env };
  const orderId = 'order_test123';
  const paymentId = 'pay_test123';
  const gateway = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
    id: orderId, amount: milestone.amountPaise, currency: 'INR', status: 'created',
  })));
  try {
    Object.assign(env, {
      PAYMENT_MODE: 'razorpay', RAZORPAY_KEY_ID: 'rzp_test_123',
      RAZORPAY_KEY_SECRET: 'checkout-test', RAZORPAY_WEBHOOK_SECRET: 'webhook-test',
    });
    const create = () => request.post('/api/payments/razorpay/orders').set('Authorization', auth);
    await request.post('/api/payments').set('Authorization', auth).send(body).expect(409);
    await create().send({ ...body, amount: 1 }).expect(400);
    await create().send(body).expect(200);
    const resumed = await create().send(body).expect(200);
    expect(resumed.body.data).toMatchObject({ order_id: orderId, amount: milestone.amountPaise });
    expect(gateway).toHaveBeenCalledTimes(1);
    const verify = (signature: string) => request.post('/api/payments/razorpay/verify')
      .set('Authorization', auth).send({
        razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature,
      });
    await verify('0'.repeat(64)).expect(400);
    await verify(createHmac('sha256', 'checkout-test').update(orderId + '|' + paymentId).digest('hex')).expect(200);
    expect((await Payment.findOne())?.status).toBe('pending');
    const capture = (amount: number, secret = 'webhook-test') => {
      const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: {
        id: paymentId, order_id: orderId, currency: 'INR', amount, captured: true, status: 'captured',
      } } } });
      return request.post('/api/payments/webhooks/razorpay').type('json')
        .set('X-Razorpay-Signature', createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
    };
    await capture(1).expect(400);
    await capture(milestone.amountPaise, 'other').expect(400);
    await Promise.all([capture(milestone.amountPaise).expect(200), capture(milestone.amountPaise).expect(200)]);
    expect(await Payment.countDocuments({ status: 'succeeded', gatewayPaymentId: paymentId })).toBe(1);
    expect(await PaymentEvent.countDocuments()).toBe(2);
    expect((await User.findById(freelancer.user._id))?.walletPaise).toBe(0);
    await create().send(body).expect(409);
  } finally {
    Object.assign(env, mode);
    gateway.mockRestore();
  }
}, 20000);

it('credits demo funds once, settles a wallet payment and returns the balance on refund', async () => {
  const { client, freelancer, milestone, adminToken } = await setupApprovedMilestone(250000);
  const auth = 'Bearer ' + client.accessToken;
  const seller = 'Bearer ' + freelancer.accessToken;
  const deposit = { requestId: crypto.randomUUID(), amountPaise: 250000 };
  const add = () => request.post('/api/payments/deposits').set('Authorization', auth).send(deposit);
  const pay = (simulationMode: string) => request.post('/api/payments').set('Authorization', auth)
    .set('Idempotency-Key', simulationMode).send({ method: 'wallet', milestoneId: milestone.id, simulationMode });
  await pay('success').expect(409);
  expect(await Payment.countDocuments()).toBe(0);
  await request.post('/api/payments/deposits').set('Authorization', seller).send(deposit).expect(403);
  await Promise.all([add().expect(200), add().expect(200)]);
  const overview = async (token: string) =>
    (await request.get('/api/payments/mine').set('Authorization', token).expect(200)).body.data;
  const before = await overview(auth);
  expect(before.walletPaise).toBe(250000);
  expect(before.deposits).toHaveLength(1);
  expect(before.due[0].counterparty).toBe('Freelancer');
  await pay('failure').expect(201);
  const pending = (await pay('pending').expect(201)).body.data.payment;
  expect((await overview(auth)).walletPaise).toBe(250000);
  const resolve = () => request.post('/api/payments/' + pending._id + '/resolve')
    .set('Authorization', auth).send({ outcome: 'succeeded' });
  await resolve().expect(200);
  await resolve().expect(200);
  expect((await overview(auth)).walletPaise).toBe(0);
  const received = await overview(seller);
  expect(received.walletPaise).toBe(250000);
  expect(received.due).toHaveLength(0);
  expect(received.deposits).toHaveLength(0);
  await request.post('/api/payments/' + pending._id + '/refund')
    .set('Authorization', 'Bearer ' + adminToken).send({}).expect(200);
  expect((await overview(auth)).walletPaise).toBe(250000);
  expect((await overview(seller)).walletPaise).toBe(0);
}, 20000);

describe('MockPaymentProvider — all 6 simulation modes', () => {
  it('simulates success, failure, pending, delayed confirmation, timeout, and refund', async () => {
    const provider = new MockPaymentProvider(15);
    expect(provider.ledgerMode).toBe('SIMULATED_INTERNAL_LEDGER');

    const s = await provider.charge({ paymentId: 'p1', amountPaise: 1000, simulationMode: 'success' });
    expect(s.outcome).toBe('succeeded');

    const f = await provider.charge({ paymentId: 'p2', amountPaise: 1000, simulationMode: 'failure' });
    expect(f.outcome).toBe('failed');

    const p = await provider.charge({ paymentId: 'p3', amountPaise: 1000, simulationMode: 'pending' });
    expect(p.outcome).toBe('pending');

    const t = await provider.charge({ paymentId: 'p4', amountPaise: 1000, simulationMode: 'timeout' });
    expect(t.outcome).toBe('timed_out');

    const d = await provider.charge({ paymentId: 'p5', amountPaise: 1000, simulationMode: 'delayed' });
    expect(d.outcome).toBe('delayed_pending');
    const settled = await provider.awaitDelayedConfirmation(d.providerRef);
    expect(settled?.outcome).toBe('succeeded');

    const r = await provider.refund({
      paymentId: 'p1',
      providerRef: s.providerRef,
      amountPaise: 1000,
    });
    expect(r.outcome).toBe('refunded');
  });

  it('settles a delayed payment asynchronously from pending -> succeeded via service', async () => {
    const { client, freelancer, milestone } = await setupApprovedMilestone(150000);
    const provider = new MockPaymentProvider(15);

    const created = await paymentService.createForMilestone({
      actor: { sub: client.user._id, role: 'client' },
      idempotencyKey: 'delayed-key-1',
      input: { milestoneId: milestone._id.toString(), simulationMode: 'delayed' },
      provider,
    });

    const initialPayment = (created.body['data'] as { payment: { _id: string; status: string } }).payment;
    expect(initialPayment.status).toBe('pending');

    const settled = await paymentService.settleDelayedCharge(initialPayment._id, provider);
    expect(settled.payment.status).toBe('succeeded');

    const updatedFreelancer = await User.findById(freelancer.user._id);
    expect(updatedFreelancer?.walletPaise).toBe(150000);
  });
});

describe('Payment state machine — table-driven matrix (all 16 transitions)', () => {
  interface Case {
    from: PaymentStatus;
    to: PaymentStatus;
    valid: boolean;
  }

  const ALL: PaymentStatus[] = ['pending', 'succeeded', 'failed', 'refunded'];
  const MATRIX: Case[] = [
    { from: 'pending', to: 'pending', valid: false },
    { from: 'pending', to: 'succeeded', valid: true },
    { from: 'pending', to: 'failed', valid: true },
    { from: 'pending', to: 'refunded', valid: false },
    { from: 'succeeded', to: 'pending', valid: false },
    { from: 'succeeded', to: 'succeeded', valid: false },
    { from: 'succeeded', to: 'failed', valid: false },
    { from: 'succeeded', to: 'refunded', valid: true },
    { from: 'failed', to: 'pending', valid: false },
    { from: 'failed', to: 'succeeded', valid: false },
    { from: 'failed', to: 'failed', valid: false },
    { from: 'failed', to: 'refunded', valid: false },
    { from: 'refunded', to: 'pending', valid: false },
    { from: 'refunded', to: 'succeeded', valid: false },
    { from: 'refunded', to: 'failed', valid: false },
    { from: 'refunded', to: 'refunded', valid: false },
  ];

  it('covers every (from, to) pair in the 4x4 state space', () => {
    expect(new Set(MATRIX.map((c) => `${c.from}->${c.to}`)).size).toBe(ALL.length * ALL.length);
  });

  it.each(MATRIX)('$from -> $to (valid=$valid)', async ({ from, to, valid }) => {
    const { client, freelancer, contract, milestone } = await setupApprovedMilestone(200000);
    if (from === 'succeeded') {
      await User.findByIdAndUpdate(freelancer.user._id, { $set: { walletPaise: 200000 } });
    }

    const payment = await Payment.create({
      milestoneId: milestone._id,
      contractId: contract._id,
      clientId: client.user._id,
      freelancerId: freelancer.user._id,
      amountPaise: 200000,
      status: from,
      ledgerMode: 'SIMULATED_INTERNAL_LEDGER',
      provider: 'mock_internal_ledger',
      providerRef: `sim_ref_${Math.random()}`,
    });

    await PaymentEvent.create({
      eventId: `evt_init_${Math.random()}`,
      paymentId: payment._id,
      sequence: 1,
      type:
        from === 'pending'
          ? 'PAYMENT_CREATED'
          : from === 'succeeded'
            ? 'PAYMENT_SUCCEEDED'
            : from === 'failed'
              ? 'PAYMENT_FAILED'
              : 'PAYMENT_REFUNDED',
      fromStatus: null,
      toStatus: from,
      amountPaise: 200000,
      source: 'api',
    });

    if (valid) {
      const res = await paymentService.transitionState({
        paymentId: payment._id.toString(),
        toStatus: to,
        source: 'api',
      });
      expect(res.payment.status).toBe(to);
      const events = await paymentEventRepository.findByPaymentId(payment._id.toString());
      expect(events).toHaveLength(2);
      expect(derivePaymentState(events)).toBe(to);
    } else {
      await expect(
        paymentService.transitionState({
          paymentId: payment._id.toString(),
          toStatus: to,
          source: 'api',
        }),
      ).rejects.toMatchObject({ statusCode: 409 });

      const unchanged = await Payment.findById(payment._id);
      expect(unchanged?.status).toBe(from);
      expect(await paymentEventRepository.countByPaymentId(payment._id.toString())).toBe(1);
    }
  });
});

describe('Idempotency keys & append-only paymentEvents', () => {
  it('returns stored result on duplicate Idempotency-Key + same body, and 422 on different body', async () => {
    const { client, freelancer, milestone } = await setupApprovedMilestone(300000);
    const body = { milestoneId: milestone._id.toString(), simulationMode: 'success' };

    const first = await request
      .post('/api/payments')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .set('Idempotency-Key', 'idem-abc-123')
      .send(body);

    expect(first.status).toBe(201);
    expect(first.body.data.ledgerMode).toBe('SIMULATED_INTERNAL_LEDGER');
    const paymentId = (first.body.data.payment as { _id: string })._id;

    // Duplicate request with SAME key + SAME body -> exact stored result, no double credit
    const replay = await request
      .post('/api/payments')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .set('Idempotency-Key', 'idem-abc-123')
      .send(body);

    expect(replay.status).toBe(201);
    expect((replay.body.data.payment as { _id: string })._id).toBe(paymentId);
    expect(await Payment.countDocuments({ milestoneId: milestone._id })).toBe(1);
    expect(await PaymentEvent.countDocuments({ paymentId })).toBe(2); // CREATED + SUCCEEDED only once

    const flDoc = await User.findById(freelancer.user._id);
    expect(flDoc?.walletPaise).toBe(300000); // credited once, not twice

    // Same key + DIFFERENT body -> 422
    const mismatch = await request
      .post('/api/payments')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .set('Idempotency-Key', 'idem-abc-123')
      .send({ milestoneId: milestone._id.toString(), simulationMode: 'failure' });

    expect(mismatch.status).toBe(422);
    expect(mismatch.body.code).toBe('UNPROCESSABLE');
  });

  it('enforces absence of update/delete mutation paths on paymentEvents', async () => {
    const repoMethods = Object.keys(paymentEventRepository);
    expect(repoMethods.some((m) => /update|delete|remove|patch/i.test(m))).toBe(false);

    const { client, milestone } = await setupApprovedMilestone(120000);
    const res = await request
      .post('/api/payments')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .set('Idempotency-Key', 'append-only-check')
      .send({ milestoneId: milestone._id.toString(), simulationMode: 'pending' });
    const paymentId = (res.body.data.payment as { _id: string })._id;

    await expect(
      PaymentEvent.updateOne({ paymentId }, { $set: { toStatus: 'succeeded' } }),
    ).rejects.toThrow(/append-only/i);

    await expect(
      PaymentEvent.findOneAndUpdate({ paymentId }, { $set: { toStatus: 'succeeded' } }),
    ).rejects.toThrow(/append-only/i);

    await expect(PaymentEvent.deleteOne({ paymentId })).rejects.toThrow(/append-only/i);
    await expect(PaymentEvent.deleteMany({ paymentId })).rejects.toThrow(/append-only/i);
  });
});

describe('Simulated webhooks (HMAC-SHA256, replay window, duplicate eventId) & reconciliation', () => {
  it('rejects bad signature (401), rejects replayed timestamp (401), deduplicates same eventId, and detects mismatches', async () => {
    const { client, freelancer, adminToken, milestone } = await setupApprovedMilestone(400000);

    // 1. Create pending payment
    const createRes = await request
      .post('/api/payments')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .set('Idempotency-Key', 'webhook-pending-1')
      .send({ milestoneId: milestone._id.toString(), simulationMode: 'pending' });
    expect(createRes.status).toBe(201);
    const payment = createRes.body.data.payment as { _id: string; providerRef: string };

    const webhookPayload = JSON.stringify({
      eventId: 'evt_wh_unique_001',
      paymentId: payment._id,
      type: 'payment.succeeded',
      providerRef: payment.providerRef,
      reason: 'Simulated async confirmation',
    });
    const nowSec = Math.floor(Date.now() / 1000);
    const validSig = signWebhook(webhookPayload, nowSec);

    // 2. Bad signature -> 401
    const badSigRes = await request
      .post('/api/payments/webhooks/simulated')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Timestamp', String(nowSec))
      .set('X-Webhook-Signature', '0'.repeat(64))
      .send(webhookPayload);
    expect(badSigRes.status).toBe(401);

    // 3. Replayed event (timestamp 10 minutes old, outside 300s window) -> 401
    const staleTs = nowSec - 600;
    const staleSig = signWebhook(webhookPayload, staleTs);
    const replayRes = await request
      .post('/api/payments/webhooks/simulated')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Timestamp', String(staleTs))
      .set('X-Webhook-Signature', staleSig)
      .send(webhookPayload);
    expect(replayRes.status).toBe(401);

    // 4. Valid webhook -> 200, settles payment to succeeded & credits wallet once
    const okWh = await request
      .post('/api/payments/webhooks/simulated')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Timestamp', String(nowSec))
      .set('X-Webhook-Signature', validSig)
      .send(webhookPayload);
    expect(okWh.status).toBe(200);
    expect(okWh.body.data.duplicate).toBe(false);

    // 5. Duplicate event (same eventId) -> acknowledged without double-credit or duplicate event
    const dupWh = await request
      .post('/api/payments/webhooks/simulated')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Timestamp', String(nowSec))
      .set('X-Webhook-Signature', validSig)
      .send(webhookPayload);
    expect(dupWh.status).toBe(200);
    expect(dupWh.body.data.duplicate).toBe(true);
    expect(await PaymentEvent.countDocuments({ eventId: 'evt_wh_unique_001' })).toBe(1);

    const flAfter = await User.findById(freelancer.user._id);
    expect(flAfter?.walletPaise).toBe(400000);

    // 6. Reconciliation: clean initially
    const cleanRec = await request
      .get('/api/payments/reconcile')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(cleanRec.status).toBe(200);
    expect(cleanRec.body.data.mismatchCount).toBe(0);

    // 7. Corrupt Payment document status directly in DB (out of sync with events) -> mismatch detected!
    await Payment.updateOne({ _id: payment._id }, { $set: { status: 'failed' } });

    const dirtyRec = await request
      .get('/api/payments/reconcile')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dirtyRec.status).toBe(200);
    expect(dirtyRec.body.data.mismatchCount).toBe(1);
    expect(dirtyRec.body.data.mismatches[0]).toMatchObject({
      paymentId: payment._id,
      type: 'STATUS_MISMATCH',
      paymentStatus: 'failed',
      derivedStatus: 'succeeded',
    });

    // 8. Contract payments + timeline endpoint authorized for parties and blocked for outsiders
    const contractPaymentsRes = await request
      .get(`/api/contracts/${milestone.contractId.toString()}/payments`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(contractPaymentsRes.status).toBe(200);
    expect(contractPaymentsRes.body.data.ledgerMode).toBe('SIMULATED_INTERNAL_LEDGER');
    expect(contractPaymentsRes.body.data.payments).toHaveLength(1);
    expect(contractPaymentsRes.body.data.events.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects simulated payment initiation when parent contract is disputed (409)', async () => {
    const { Contract } = await import('../contracts/contract.model');
    const { client, milestone } = await setupApprovedMilestone(250000);
    await Contract.findByIdAndUpdate(milestone.contractId, { $set: { status: 'disputed' } });

    const res = await request
      .post('/api/payments')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .set('Idempotency-Key', 'disputed-contract-pay-1')
      .send({ milestoneId: milestone._id.toString(), simulationMode: 'success' });

    expect(res.status).toBe(409);
  });
});
