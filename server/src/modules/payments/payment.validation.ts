/**
 * Payment Zod validation schemas + OpenAPI registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const paymentContractIdParamSchema = z.object({
  contractId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export const paymentIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid payment ID format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

const paymentMethod = z.enum(['card', 'upi', 'wallet']);
export const createPaymentBodySchema = z
  .object({
    method: paymentMethod.optional(),
    milestoneId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, 'Invalid milestoneId format')
      .openapi({ example: '507f1f77bcf86cd799439012' }),
    simulationMode: z
      .enum(['success', 'failure', 'pending', 'delayed', 'timeout'])
      .default('success')
      .openapi({ example: 'success' }),
  })
  .openapi('CreatePaymentBody');

export const refundPaymentBodySchema = z
  .object({
    simulationMode: z.enum(['success', 'failure', 'timeout']).default('success'),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .default({})
  .openapi('RefundPaymentBody');

export const webhookPayloadSchema = z
  .object({
    eventId: z.string().trim().min(1).max(128).openapi({ example: 'evt_123456' }),
    paymentId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, 'Invalid paymentId format')
      .openapi({ example: '507f1f77bcf86cd799439011' }),
    type: z.enum(['payment.succeeded', 'payment.failed', 'payment.refunded']),
    providerRef: z.string().trim().min(1),
    reason: z.string().trim().max(500).optional(),
  })
  .openapi('SimulatedWebhookPayload');

export type PaymentContractIdParam = z.infer<typeof paymentContractIdParamSchema>;
export type PaymentIdParam = z.infer<typeof paymentIdParamSchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentBodySchema>;
export type RefundPaymentInput = z.infer<typeof refundPaymentBodySchema>;
export type WebhookPayloadInput = z.infer<typeof webhookPayloadSchema>;

const paymentDtoSchema = z
  .object({
    _id: z.string(),
    milestoneId: z.string(),
    contractId: z.string(),
    clientId: z.string(),
    freelancerId: z.string(),
    amountPaise: z.number().int(),
    status: z.enum(['pending', 'succeeded', 'failed', 'refunded']),
    ledgerMode: z.enum(['SIMULATED_INTERNAL_LEDGER', 'RAZORPAY']),
    gatewayPaymentId: z.string().optional(),
    method: paymentMethod.optional(),
    failureReason: z.string().optional(),
    provider: z.string(),
    providerRef: z.string(),
    createdAt: z.string().datetime(),
  })
  .openapi('Payment');

const paymentEventDtoSchema = z
  .object({
    _id: z.string(),
    eventId: z.string(),
    paymentId: z.string(),
    sequence: z.number().int(),
    type: z.enum(['PAYMENT_CREATED', 'PAYMENT_SUCCEEDED', 'PAYMENT_FAILED', 'PAYMENT_REFUNDED']),
    fromStatus: z.enum(['pending', 'succeeded', 'failed', 'refunded']).nullable(),
    toStatus: z.enum(['pending', 'succeeded', 'failed', 'refunded']),
    amountPaise: z.number().int(),
    source: z.enum(['api', 'provider_delayed', 'webhook']),
    reason: z.string().optional(),
    createdAt: z.string().datetime(),
  })
  .openapi('PaymentEvent');

export const depositBody = z.object({
  amountPaise: z.number().int().min(100).max(100000000),
  requestId: z.string().uuid(),
}).strict();

export const resolveBody = z.object({ outcome: z.enum(['succeeded', 'failed']) }).strict();

const deposit = z.object({
  _id: z.string(),
  amountPaise: z.number().int(),
  createdAt: z.string().datetime(),
}).openapi('DemoDeposit');

const due = z.object({
  _id: z.string(),
  contractId: z.string(),
  title: z.string(),
  counterparty: z.string(),
  amountPaise: z.number().int(),
}).openapi('DueMilestone');

const overview = z.object({
  simulated: z.boolean(),
  walletPaise: z.number().int(),
  deposits: z.array(deposit),
  due: z.array(due),
  payments: z.array(paymentDtoSchema.extend({
    title: z.string(),
    counterparty: z.string(),
  })),
});

function ok(schema: z.ZodTypeAny) {
  return {
    description: 'Success',
    content: { 'application/json': { schema: z.object({ success: z.literal(true), data: schema }) } },
  };
}

registry.registerPath({
  method: 'get', path: '/payments/mine', tags: ['Payments'], security: [{ bearerAuth: [] }],
  summary: 'My balance, outstanding milestones and payment activity',
  responses: { 200: ok(overview) },
});

registry.registerPath({
  method: 'post', path: '/payments/deposits', tags: ['Payments'], security: [{ bearerAuth: [] }],
  summary: 'Add simulated funds to the current client wallet',
  request: { body: { required: true, content: { 'application/json': { schema: depositBody } } } },
  responses: { 200: ok(deposit) },
});

registry.registerPath({
  method: 'post', path: '/payments/{id}/resolve', tags: ['Payments'], security: [{ bearerAuth: [] }],
  summary: 'Confirm or cancel a pending simulated payment',
  request: {
    params: paymentIdParamSchema,
    body: { required: true, content: { 'application/json': { schema: resolveBody } } },
  },
  responses: { 200: ok(paymentDtoSchema) },
});

registry.registerPath({
  method: 'get',
  path: '/contracts/{contractId}/payments',
  tags: ['Payments (Simulated Internal Ledger)'],
  summary: 'List payments and event history for a contract',
  security: [{ bearerAuth: [] }],
  request: { params: paymentContractIdParamSchema },
  responses: {
    200: {
      description: 'Contract payments and append-only event timeline',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({
              payments: z.array(paymentDtoSchema),
              events: z.array(paymentEventDtoSchema),
              ledgerMode: z.enum(['SIMULATED_INTERNAL_LEDGER', 'RAZORPAY']),
              testMode: z.boolean(),
            }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'post',
  path: '/payments',
  tags: ['Payments (Simulated Internal Ledger)'],
  summary:
    'Create simulated ledger payment for an approved milestone (requires Idempotency-Key header)',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createPaymentBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Payment recorded on simulated internal ledger',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({
              payment: paymentDtoSchema,
              ledgerMode: z.literal('SIMULATED_INTERNAL_LEDGER'),
            }),
          }),
        },
      },
    },
    422: {
      description: 'Idempotency-Key reused with different request payload',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/payments/{id}/refund',
  tags: ['Payments (Simulated Internal Ledger)'],
  summary: 'Refund a succeeded simulated ledger payment (admin only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: paymentIdParamSchema,
    body: {
      required: false,
      content: { 'application/json': { schema: refundPaymentBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Payment refunded',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ payment: paymentDtoSchema }),
          }),
        },
      },
    },
    409: { description: 'Invalid transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'post',
  path: '/payments/webhooks/simulated',
  tags: ['Payments (Simulated Internal Ledger)'],
  summary: 'Simulated webhook receiver (HMAC-SHA256 + timestamp tolerance + eventId dedup)',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: webhookPayloadSchema } },
    },
  },
  responses: {
    200: {
      description: 'Webhook processed or duplicate acknowledged',
      content: { 'application/json': { schema: z.object({ success: z.literal(true) }) } },
    },
    401: { description: 'Invalid signature or expired timestamp', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'get',
  path: '/payments/reconcile',
  tags: ['Payments (Simulated Internal Ledger)'],
  summary: 'Reconcile payments against append-only paymentEvents (admin only)',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Reconciliation report',
      content: { 'application/json': { schema: z.object({ success: z.literal(true) }) } },
    },
  },
});
