import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { env } from '../../config/env';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership } from '../../utils/ownership';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { milestoneService } from '../milestones/milestone.service';
import { Payment } from './payment.model';
import { paymentService } from './payment.service';
import { ProviderChargeInput, ProviderChargeResult } from './paymentProvider';
import { capturedPayment, checkoutBody, providerOrder } from './razorpay.validation';

function gatewayName() {
  return env.RAZORPAY_KEY_ID!.startsWith('rzp_test_') ? 'razorpay_test' : 'razorpay_live';
}

async function charge(input: ProviderChargeInput): Promise<ProviderChargeResult> {
  const auth = Buffer.from(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET).toString('base64');
  let result: unknown;
  try {
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: input.amountPaise, currency: 'INR', receipt: input.paymentId }),
    });
    if (!response.ok) throw new Error('Order rejected');
    result = await response.json();
  } catch {
    throw new HttpError(502, 'Razorpay could not create this order. Try again.');
  }
  const order = providerOrder.safeParse(result);
  if (!order.success || order.data.amount !== input.amountPaise) {
    throw new HttpError(502, 'Razorpay returned unexpected order details');
  }
  return { providerRef: order.data.id, outcome: 'pending' };
}

export async function createCheckout(actor: JwtPayload, milestoneId: string) {
  const { contract, milestone } = await milestoneService.getMilestoneWithContract(milestoneId);
  assertOwnership(contract.clientId, actor, { allowAdmin: false, message: 'Only the client can pay' });
  if (!['active', 'completed'].includes(contract.status) || milestone.status !== 'approved') {
    throw new HttpError(409, 'This milestone is unavailable for payment');
  }

  const active = () => Payment.findOne({ milestoneId, status: { $in: ['pending', 'succeeded'] } });
  let payment = await active();
  if (!payment) {
    try {
      await paymentService.createForMilestone({
        actor, idempotencyKey: randomUUID(),
        input: { milestoneId, simulationMode: 'pending' },
        provider: { name: gatewayName(), ledgerMode: 'RAZORPAY', charge },
      });
    } catch (error) {
      // Concurrent callers can only use the order that won the unique milestone index.
      if (!(error instanceof HttpError && error.statusCode === 409)) throw error;
    }
    payment = await active();
  }
  if (!payment || payment.status !== 'pending' || payment.provider !== gatewayName() ||
      payment.amountPaise !== milestone.amountPaise) {
    throw new HttpError(409, 'Payment already completed or unavailable. Refresh the contract.');
  }
  return {
    key: env.RAZORPAY_KEY_ID!, order_id: payment.providerRef,
    amount: payment.amountPaise, currency: 'INR',
  };
}

function verifySignature(raw: string | Buffer, signature: string | undefined, secret: string) {
  const expected = createHmac('sha256', secret).update(raw).digest();
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature) ||
      !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
    throw new HttpError(400, 'Invalid Razorpay signature');
  }
}

export async function verifyCheckout(actor: JwtPayload, result: z.infer<typeof checkoutBody>) {
  const payment = await Payment.findOne({
    providerRef: result.razorpay_order_id, provider: gatewayName(), clientId: actor.sub,
  });
  if (!payment) throw new HttpError(404, 'Checkout order unavailable');
  verifySignature(payment.providerRef + '|' + result.razorpay_payment_id,
    result.razorpay_signature, env.RAZORPAY_KEY_SECRET!);
  // A checkout callback authenticates the response. Only the capture event settles the order.
}

export async function receiveCapture(raw: Buffer | undefined, signature: string | undefined) {
  if (!raw) throw new HttpError(400, 'Missing webhook body');
  verifySignature(raw, signature, env.RAZORPAY_WEBHOOK_SECRET!);
  const event = JSON.parse(raw.toString('utf8'));
  if (event.event !== 'payment.captured') return;
  const capture = capturedPayment.parse(event.payload?.payment?.entity);
  const filter = { provider: gatewayName(), providerRef: capture.order_id, ledgerMode: 'RAZORPAY' };
  try {
    await runInTransaction(async (session) => {
      const payment = await Payment.findOne(filter).session(session);
      if (!payment) throw new HttpError(404, 'Unknown Razorpay order');
      if (payment.amountPaise !== capture.amount) throw new HttpError(400, 'Capture amount mismatch');
      if (payment.gatewayPaymentId === capture.id) return;
      if (payment.status !== 'pending') throw new HttpError(409, 'Order is already settled');
      await Payment.updateOne({ _id: payment._id }, { $set: { gatewayPaymentId: capture.id } }, { session });
      await paymentService.transitionState({
        paymentId: payment.id, toStatus: 'succeeded', source: 'webhook',
        eventId: 'razorpay:capture:' + capture.id, reason: 'Razorpay payment captured', session,
      });
    });
  } catch (error) {
    if (isMongoDuplicateKeyError(error) && await Payment.exists({ ...filter, gatewayPaymentId: capture.id })) return;
    throw error;
  }
}
