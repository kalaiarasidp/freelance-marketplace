/**
 * Payment service for simulated settlement and Razorpay capture.
 *
 * Implements:
 * - Payment state machine (`pending -> succeeded | failed`, `succeeded -> refunded`)
 * - Idempotency-Key deduplication (same key+body => stored result; same key+diff body => 422)
 * - Append-only `paymentEvents` event log (every state change appends an event)
 * - HMAC-SHA256 webhook verification with `timingSafeEqual` on raw body & replay window
 * - Reconciliation comparing `payments` snapshots to event-sourced state
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import mongoose, { ClientSession } from 'mongoose';
import { env } from '../../config/env';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership, assertParticipant } from '../../utils/ownership';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { AuditActorRole } from '../audit/auditLog.model';
import { auditService } from '../audit/audit.service';
import { contractRepository } from '../contracts/contract.repository';
import { milestoneService } from '../milestones/milestone.service';
import { userRepository } from '../users/user.repository';
import { idempotencyRepository } from './idempotency.repository';
import { IPayment, PaymentStatus } from './payment.model';
import { paymentRepository } from './payment.repository';
import {
  derivePaymentState,
  IPaymentEvent,
  PaymentEventSource,
  PaymentEventType,
} from './paymentEvent.model';
import { paymentEventRepository } from './paymentEvent.repository';
import { MockPaymentProvider, PaymentProvider } from './paymentProvider';
import {
  CreatePaymentInput,
  RefundPaymentInput,
  WebhookPayloadInput,
  webhookPayloadSchema,
} from './payment.validation';

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, ReadonlyArray<PaymentStatus>> = {
  pending: ['succeeded', 'failed'],
  succeeded: ['refunded'],
  failed: [],
  refunded: [],
};

const STATUS_TO_EVENT_TYPE: Record<PaymentStatus, PaymentEventType> = {
  pending: 'PAYMENT_CREATED',
  succeeded: 'PAYMENT_SUCCEEDED',
  failed: 'PAYMENT_FAILED',
  refunded: 'PAYMENT_REFUNDED',
};

const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300; // 5 minutes

export const defaultPaymentProvider = new MockPaymentProvider(1800);

function ledgerMode(): IPayment['ledgerMode'] {
  return env.PAYMENT_MODE === 'razorpay' ? 'RAZORPAY' : 'SIMULATED_INTERNAL_LEDGER';
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function hashRequestBody(body: unknown): string {
  const canonical = JSON.stringify(canonicalize(body));
  return createHash('sha256').update(canonical).digest('hex');
}

export interface TransitionPaymentParams {
  paymentId: string;
  toStatus: PaymentStatus;
  source: PaymentEventSource;
  eventId?: string;
  actorId?: string;
  actorRole?: AuditActorRole;
  reason?: string;
  session?: ClientSession;
}

async function applyTransitionInSession(
  params: TransitionPaymentParams & { session: ClientSession },
): Promise<{ payment: IPayment; event: IPaymentEvent }> {
  const { paymentId, toStatus, source, eventId, actorId, actorRole, reason, session } = params;

  const payment = await paymentRepository.findById(paymentId, session);
  if (!payment) {
    throw new HttpError(404, 'Payment not found');
  }

  if (!PAYMENT_TRANSITIONS[payment.status].includes(toStatus)) {
    throw new HttpError(
      409,
      `Cannot transition payment from ${payment.status} to ${toStatus}`,
    );
  }

  const seq = (await paymentEventRepository.countByPaymentId(paymentId, session)) + 1;
  const event = await paymentEventRepository.append(
    {
      eventId: eventId ?? `evt_${randomUUID()}`,
      paymentId,
      sequence: seq,
      type: STATUS_TO_EVENT_TYPE[toStatus],
      fromStatus: payment.status,
      toStatus,
      amountPaise: payment.amountPaise,
      source,
      actorId,
      reason,
    },
    session,
  );

  const updated = await paymentRepository.transitionStatus(
    paymentId,
    payment.status,
    toStatus,
    session,
    toStatus === 'failed' ? reason : undefined,
  );
  if (!updated) {
    throw new HttpError(409, 'Payment state changed concurrently');
  }

  // Simulated internal ledger balance updates
  if (payment.ledgerMode === 'SIMULATED_INTERNAL_LEDGER' && toStatus === 'succeeded') {
    if (payment.method === 'wallet') {
      const payer = await userRepository.debitWalletIfSufficient(
        payment.clientId.toString(), payment.amountPaise, session,
      );
      if (!payer) throw new HttpError(409, 'Add demo funds or choose another payment method.');
    }
    const recipient = await userRepository.creditWallet(
      payment.freelancerId.toString(),
      payment.amountPaise,
      session,
    );
    if (!recipient) throw new HttpError(404, 'Freelancer account unavailable');
  } else if (payment.ledgerMode === 'SIMULATED_INTERNAL_LEDGER' && toStatus === 'refunded') {
    const debited = await userRepository.debitWalletIfSufficient(
      payment.freelancerId.toString(),
      payment.amountPaise,
      session,
    );
    if (!debited) {
      throw new HttpError(
        409,
        'Freelancer ledger balance insufficient for refund (cannot go below 0 paise)',
      );
    }
    const client = await userRepository.creditWallet(
      payment.clientId.toString(),
      payment.amountPaise,
      session,
    );
    if (!client) throw new HttpError(404, 'Client account unavailable');
  }

  await auditService.record(
    {
      actorId: actorId ?? 'system',
      actorRole: actorRole ?? (actorId ? 'client' : 'system'),
      action: `PAYMENT_${toStatus.toUpperCase()}`,
      entityType: 'payment',
      entityId: paymentId,
      before: { status: payment.status, amountPaise: payment.amountPaise },
      after: { status: updated.status, amountPaise: updated.amountPaise, source },
    },
    session,
  );

  return { payment: updated, event };
}

export interface ReconciliationMismatch {
  paymentId: string;
  type: 'NO_EVENTS' | 'STATUS_MISMATCH' | 'AMOUNT_MISMATCH';
  paymentStatus: PaymentStatus;
  derivedStatus: PaymentStatus | null;
  eventCount: number;
  details: string;
}

export interface ReconciliationReport {
  ledgerMode: IPayment['ledgerMode'];
  checkedCount: number;
  mismatchCount: number;
  mismatches: ReconciliationMismatch[];
}

export const paymentService = {
  /**
   * Single state-machine transition function usable by services, delayed
   * provider settlement, webhooks, and tests.
   */
  async transitionState(
    params: TransitionPaymentParams,
  ): Promise<{ payment: IPayment; event: IPaymentEvent }> {
    if (params.session) {
      return applyTransitionInSession({ ...params, session: params.session });
    }
    return runInTransaction((session) =>
      applyTransitionInSession({ ...params, session }),
    );
  },

  async createForMilestone(params: {
    actor: JwtPayload;
    idempotencyKey: string | undefined;
    input: CreatePaymentInput;
    provider?: Pick<PaymentProvider, 'name' | 'ledgerMode' | 'charge'>;
  }): Promise<{
    statusCode: number;
    body: Record<string, unknown>;
    idempotentReplay: boolean;
  }> {
    const { actor, idempotencyKey, input, provider = defaultPaymentProvider } = params;
    if (ledgerMode() !== provider.ledgerMode) {
      throw new HttpError(409, 'This payment method is disabled');
    }

    if (!idempotencyKey || idempotencyKey.trim().length === 0) {
      throw new HttpError(400, 'Idempotency-Key header is required');
    }
    if (idempotencyKey.length > 128) {
      throw new HttpError(400, 'Idempotency-Key must be at most 128 characters');
    }

    const normalizedKey = idempotencyKey.trim();
    const compositeKey = `${actor.sub}:POST:/api/payments:${normalizedKey}`;
    const requestHash = hashRequestBody(input);

    // 1. Check existing idempotency key before doing any work
    const existingIdem = await idempotencyRepository.findByCompositeKey(compositeKey);
    if (existingIdem) {
      if (existingIdem.requestHash !== requestHash) {
        throw new HttpError(
          422,
          'Idempotency-Key was already used with a different request payload',
        );
      }
      return {
        statusCode: existingIdem.responseStatus,
        body: existingIdem.responseBody,
        idempotentReplay: true,
      };
    }

    // 2. Verify milestone + ownership + approved state before invoking provider
    const { milestone, contract } = await milestoneService.getMilestoneWithContract(
      input.milestoneId,
    );

    assertOwnership(contract.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can initiate milestone payment',
    });

    if (contract.status !== 'active' && contract.status !== 'completed') {
      throw new HttpError(
        409,
        `Cannot initiate payment when contract is in ${contract.status} status`,
      );
    }

    if (milestone.status !== 'approved') {
      throw new HttpError(409, 'Milestone must be approved before creating a payment');
    }

    // External calls stay outside retried database transactions.
    const paymentId = new mongoose.Types.ObjectId();
    let charge = await provider.charge({
      paymentId: paymentId.toString(),
      amountPaise: milestone.amountPaise,
      simulationMode: input.simulationMode,
    });

    // Await the demo delay before opening the transaction. The stored response
    // and retries then reflect the same final outcome, including wallet debits.
    const delayed = charge.outcome === 'delayed_pending' && provider === defaultPaymentProvider;
    if (delayed) {
      const confirmed = await defaultPaymentProvider.awaitDelayedConfirmation(charge.providerRef);
      if (!confirmed) throw new HttpError(409, 'Demo confirmation unavailable. Try again.');
      charge = confirmed;
    }

    // 4. Persist payment, append-only events, ledger credit, and idempotency record
    try {
      const result = await runInTransaction(async (session) => {
        // Re-check idempotency inside transaction in case of concurrent duplicate
        const concurrentIdem = await idempotencyRepository.findByCompositeKey(
          compositeKey,
          session,
        );
        if (concurrentIdem) {
          if (concurrentIdem.requestHash !== requestHash) {
            throw new HttpError(
              422,
              'Idempotency-Key was already used with a different request payload',
            );
          }
          return {
            statusCode: concurrentIdem.responseStatus,
            body: concurrentIdem.responseBody,
            idempotentReplay: true,
          };
        }

        // Re-verify milestone & contract state inside the transaction against concurrent disputes/cancellations
        const { milestone: freshMilestone, contract: freshContract } =
          await milestoneService.getMilestoneWithContract(input.milestoneId, session);
        if (freshContract.status !== 'active' && freshContract.status !== 'completed') {
          throw new HttpError(
            409,
            `Cannot initiate payment when contract is in ${freshContract.status} status`,
          );
        }
        if (freshMilestone.status !== 'approved') {
          throw new HttpError(409, 'Milestone must be approved before creating a payment');
        }

        let payment = await paymentRepository.create(
          {
            _id: paymentId,
            milestoneId: milestone._id.toString(),
            contractId: contract._id.toString(),
            clientId: contract.clientId.toString(),
            freelancerId: contract.freelancerId.toString(),
            amountPaise: milestone.amountPaise,
            status: 'pending',
            provider: provider.name,
            method: provider.ledgerMode === 'SIMULATED_INTERNAL_LEDGER' ? input.method : undefined,
            ledgerMode: provider.ledgerMode,
            providerRef: charge.providerRef,
          },
          session,
        );

        const createdEvent = await paymentEventRepository.append(
          {
            eventId: `evt_${randomUUID()}`,
            paymentId: payment._id.toString(),
            sequence: 1,
            type: 'PAYMENT_CREATED',
            fromStatus: null,
            toStatus: 'pending',
            amountPaise: payment.amountPaise,
            source: 'api',
            actorId: actor.sub,
            reason: provider.ledgerMode === 'RAZORPAY'
              ? 'Razorpay order created'
              : `Simulated internal ledger payment initiated (${input.simulationMode})`,
          },
          session,
        );

        const events: IPaymentEvent[] = [createdEvent];

        if (charge.outcome === 'succeeded') {
          const settled = await applyTransitionInSession({
            paymentId: payment._id.toString(),
            toStatus: 'succeeded',
            source: delayed ? 'provider_delayed' : 'api',
            actorId: actor.sub,
            reason: delayed ? 'Demo payment confirmed after delay' : 'Simulated immediate success',
            session,
          });
          payment = settled.payment;
          events.push(settled.event);
        } else if (charge.outcome === 'failed' || charge.outcome === 'timed_out') {
          const failed = await applyTransitionInSession({
            paymentId: payment._id.toString(),
            toStatus: 'failed',
            source: 'api',
            actorId: actor.sub,
            reason: charge.reason ?? 'Simulated failure',
            session,
          });
          payment = failed.payment;
          events.push(failed.event);
        }

        const responseBody: Record<string, unknown> = {
          success: true,
          data: {
            payment: payment.toObject(),
            events: events.map((e) => e.toObject()),
            ledgerMode: payment.ledgerMode,
          },
          message: 'Payment recorded',
        };

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await idempotencyRepository.saveResult(
          {
            compositeKey,
            userId: actor.sub,
            key: normalizedKey,
            requestHash,
            responseStatus: 201,
            responseBody,
            expiresAt,
          },
          session,
        );

        return {
          statusCode: 201,
          body: responseBody,
          idempotentReplay: false,
        };
      });

      return result;
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        const stored = await idempotencyRepository.findByCompositeKey(compositeKey);
        if (stored) {
          if (stored.requestHash !== requestHash) {
            throw new HttpError(
              422,
              'Idempotency-Key was already used with a different request payload',
            );
          }
          return {
            statusCode: stored.responseStatus,
            body: stored.responseBody,
            idempotentReplay: true,
          };
        }
        throw new HttpError(409, 'A pending or succeeded payment already exists for this milestone');
      }
      throw err;
    }
  },

  /** Settles a delayed MockPaymentProvider charge via the state machine. */
  async settleDelayedCharge(
    paymentId: string,
    provider: MockPaymentProvider = defaultPaymentProvider,
  ): Promise<{ payment: IPayment; event: IPaymentEvent }> {
    const payment = await paymentRepository.findById(paymentId);
    if (!payment) {
      throw new HttpError(404, 'Payment not found');
    }
    const delayed = await provider.awaitDelayedConfirmation(payment.providerRef);
    if (!delayed) {
      throw new HttpError(404, 'No pending delayed confirmation found for this payment');
    }
    return this.transitionState({
      paymentId,
      toStatus: delayed.outcome === 'succeeded' ? 'succeeded' : 'failed',
      source: 'provider_delayed',
      reason: 'Simulated delayed confirmation completed',
    });
  },

  async refund(
    paymentId: string,
    actor: JwtPayload,
    input: RefundPaymentInput,
    provider: PaymentProvider = defaultPaymentProvider,
  ): Promise<{ payment: IPayment; event: IPaymentEvent }> {
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Only an admin can refund a simulated ledger payment');
    }

    const payment = await paymentRepository.findById(paymentId);
    if (!payment) {
      throw new HttpError(404, 'Payment not found');
    }

    if (payment.ledgerMode !== 'SIMULATED_INTERNAL_LEDGER') {
      throw new HttpError(409, 'Use Razorpay to refund gateway payments');
    }
    if (!PAYMENT_TRANSITIONS[payment.status].includes('refunded')) {
      throw new HttpError(
        409,
        `Cannot transition payment from ${payment.status} to refunded`,
      );
    }

    const refundRes = await provider.refund({
      paymentId,
      providerRef: payment.providerRef,
      amountPaise: payment.amountPaise,
      simulationMode: input.simulationMode,
    });

    if (refundRes.outcome !== 'refunded') {
      throw new HttpError(502, refundRes.reason ?? 'Simulated refund provider failure');
    }

    return this.transitionState({
      paymentId,
      toStatus: 'refunded',
      source: 'api',
      actorId: actor.sub,
      actorRole: actor.role,
      reason: input.reason ?? 'Admin refund on simulated internal ledger',
    });
  },

  async getById(
    paymentId: string,
    actor: JwtPayload,
  ): Promise<{ payment: IPayment; derivedStatus: PaymentStatus | null; events: IPaymentEvent[] }> {
    const payment = await paymentRepository.findById(paymentId);
    if (!payment) {
      throw new HttpError(404, 'Payment not found');
    }

    assertParticipant([payment.clientId, payment.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view this payment',
    });

    const events = await paymentEventRepository.findByPaymentId(paymentId);
    return {
      payment,
      derivedStatus: derivePaymentState(events),
      events,
    };
  },

  async processSimulatedWebhook(params: {
    rawBody: Buffer | undefined;
    signatureHeader: string | undefined;
    timestampHeader: string | undefined;
    nowSeconds?: number;
  }): Promise<{ duplicate: boolean; eventId: string; payment?: IPayment }> {
    const { rawBody, signatureHeader, timestampHeader } = params;
    const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);

    if (!timestampHeader || !/^\d+$/.test(timestampHeader)) {
      throw new HttpError(401, 'Missing or invalid X-Webhook-Timestamp header');
    }
    const tsSec = Number(timestampHeader);
    if (Math.abs(nowSec - tsSec) > WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS) {
      throw new HttpError(401, 'Webhook timestamp outside replay tolerance window');
    }

    if (!rawBody || !signatureHeader || !/^[0-9a-fA-F]{64}$/.test(signatureHeader)) {
      throw new HttpError(401, 'Missing or malformed webhook signature');
    }

    const expectedHex = createHmac('sha256', env.WEBHOOK_SECRET)
      .update(`${timestampHeader}.${rawBody.toString('utf8')}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = Buffer.from(signatureHeader, 'hex');
    if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
      throw new HttpError(401, 'Invalid webhook signature');
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new HttpError(400, 'Invalid JSON webhook payload');
    }
    const payload: WebhookPayloadInput = webhookPayloadSchema.parse(parsedJson);

    // Fast duplicate check
    if (await paymentEventRepository.existsByEventId(payload.eventId)) {
      return { duplicate: true, eventId: payload.eventId };
    }

    const targetStatusMap: Record<WebhookPayloadInput['type'], PaymentStatus> = {
      'payment.succeeded': 'succeeded',
      'payment.failed': 'failed',
      'payment.refunded': 'refunded',
    };
    const toStatus = targetStatusMap[payload.type];

    try {
      const { payment } = await runInTransaction(async (session) => {
        if (await paymentEventRepository.existsByEventId(payload.eventId, session)) {
          return { payment: undefined, duplicate: true };
        }
        const existing = await paymentRepository.findById(payload.paymentId, session);
        if (!existing) {
          throw new HttpError(404, 'Payment not found');
        }
        if (existing.ledgerMode !== 'SIMULATED_INTERNAL_LEDGER' || existing.providerRef !== payload.providerRef) {
          throw new HttpError(400, 'Webhook providerRef does not match payment');
        }
        const transitioned = await applyTransitionInSession({
          paymentId: payload.paymentId,
          toStatus,
          source: 'webhook',
          eventId: payload.eventId,
          reason: payload.reason ?? `Webhook event ${payload.type}`,
          session,
        });
        return { payment: transitioned.payment, duplicate: false };
      });

      return payment
        ? { duplicate: false, eventId: payload.eventId, payment }
        : { duplicate: true, eventId: payload.eventId };
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        return { duplicate: true, eventId: payload.eventId };
      }
      throw err;
    }
  },

  /**
   * Reconciles stored `payments` state against the append-only `paymentEvents`
   * stream and reports any drift or missing-event anomalies.
   */
  async reconcilePayments(paymentIds?: string[]): Promise<ReconciliationReport> {
    const payments = await paymentRepository.findAll(paymentIds);
    const ids = payments.map((p) => p._id.toString());
    const allEvents = ids.length > 0 ? await paymentEventRepository.findByPaymentIds(ids) : [];

    const eventsByPayment = new Map<string, IPaymentEvent[]>();
    for (const ev of allEvents) {
      const key = ev.paymentId.toString();
      const list = eventsByPayment.get(key) ?? [];
      list.push(ev);
      eventsByPayment.set(key, list);
    }

    const mismatches: ReconciliationMismatch[] = [];

    for (const payment of payments) {
      const pId = payment._id.toString();
      const events = eventsByPayment.get(pId) ?? [];

      if (events.length === 0) {
        mismatches.push({
          paymentId: pId,
          type: 'NO_EVENTS',
          paymentStatus: payment.status,
          derivedStatus: null,
          eventCount: 0,
          details: 'Payment has zero records in paymentEvents',
        });
        continue;
      }

      const derivedStatus = derivePaymentState(events);
      if (payment.status !== derivedStatus) {
        mismatches.push({
          paymentId: pId,
          type: 'STATUS_MISMATCH',
          paymentStatus: payment.status,
          derivedStatus,
          eventCount: events.length,
          details: `Payment status '${payment.status}' does not match event-derived '${derivedStatus}'`,
        });
        continue;
      }

      const badAmount = events.find((e) => e.amountPaise !== payment.amountPaise);
      if (badAmount) {
        mismatches.push({
          paymentId: pId,
          type: 'AMOUNT_MISMATCH',
          paymentStatus: payment.status,
          derivedStatus,
          eventCount: events.length,
          details: `Event ${badAmount.eventId} amount ${badAmount.amountPaise} != payment ${payment.amountPaise}`,
        });
      }
    }

    return {
      ledgerMode: ledgerMode(),
      checkedCount: payments.length,
      mismatchCount: mismatches.length,
      mismatches,
    };
  },

  async listForContract(
    contractId: string,
    actor: JwtPayload,
  ): Promise<{
    payments: IPayment[];
    events: IPaymentEvent[];
    ledgerMode: IPayment['ledgerMode'];
    testMode: boolean;
  }> {
    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }
    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view payments for this contract',
    });

    const payments = await paymentRepository.findByContractId(contractId);
    const ids = payments.map((p) => p._id.toString());
    const events = ids.length > 0 ? await paymentEventRepository.findByPaymentIds(ids) : [];
    return {
      payments,
      events,
      ledgerMode: ledgerMode(),
      testMode: env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') ?? false,
    };
  },
};
