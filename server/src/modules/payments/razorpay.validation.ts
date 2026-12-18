import { registry } from '../../config/openapi';
import { z } from '../../lib/zod';

export const orderBody = z.object({ milestoneId: z.string().regex(/^[a-f0-9]{24}$/i) }).strict();
const providerOrderId = z.string().regex(/^order_[a-zA-Z0-9]+$/);
const providerPaymentId = z.string().regex(/^pay_[a-zA-Z0-9]+$/);
export const checkoutBody = z.object({
  razorpay_order_id: providerOrderId,
  razorpay_payment_id: providerPaymentId,
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
}).openapi('CheckoutResult');

export const providerOrder = z.object({
  id: providerOrderId, amount: z.number().int(), currency: z.literal('INR'),
  status: z.literal('created'),
});
export const capturedPayment = z.object({
  id: providerPaymentId, order_id: providerOrderId, amount: z.number().int(),
  currency: z.literal('INR'), status: z.literal('captured'), captured: z.literal(true),
});

const orderDetails = z.object({
  key: z.string(), order_id: providerOrderId, amount: z.number().int(), currency: z.literal('INR'),
});
const verified = z.object({ verified: z.boolean() });
for (const [path, schema, result] of [
  ['/payments/razorpay/orders', orderBody, orderDetails],
  ['/payments/razorpay/verify', checkoutBody, verified],
] as const) {
  registry.registerPath({
    method: 'post', path, tags: ['Razorpay'], security: [{ bearerAuth: [] }],
    request: { body: { required: true, content: { 'application/json': { schema } } } },
    responses: { 200: {
      description: 'Success',
      content: { 'application/json': { schema: z.object({ success: z.literal(true), data: result }) } },
    } },
  });
}

registry.registerPath({
  method: 'post', path: '/payments/webhooks/razorpay', tags: ['Razorpay'],
  summary: 'Receive signed payment.captured events',
  request: { headers: z.object({ 'X-Razorpay-Signature': z.string() }) },
  responses: { 200: { description: 'Event acknowledged' } },
});
