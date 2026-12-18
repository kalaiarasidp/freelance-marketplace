/**
 * Milestone Zod validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const milestoneContractIdParamSchema = z.object({
  contractId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export const milestoneIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid milestone ID format')
    .openapi({ example: '507f1f77bcf86cd799439012' }),
});

export const milestoneItemInputSchema = z.object({
  title: z.string().trim().min(3).max(200).openapi({ example: 'API Architecture & Auth' }),
  description: z
    .string()
    .trim()
    .min(10)
    .max(2000)
    .openapi({ example: 'Deliver authentication, RBAC, and integration tests.' }),
  amountPaise: z.number().int('Amount must be integer paise').min(100).openapi({ example: 250000 }),
});

export const createMilestonesBodySchema = z
  .object({
    milestones: z.array(milestoneItemInputSchema).min(1).max(20),
  })
  .openapi('CreateMilestonesBody');

export const submitDeliverableBodySchema = z
  .object({
    deliverableUrl: z
      .string()
      .url('Deliverable URL must be valid')
      .refine((u) => u.startsWith('http://') || u.startsWith('https://'), {
        message: 'Deliverable URL must use http or https',
      })
      .openapi({ example: 'https://github.com/org/repo/pull/42' }),
    deliverableNotes: z.string().trim().max(2000).optional(),
  })
  .openapi('SubmitDeliverableBody');

export const requestRevisionBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Revision reason must be at least 5 characters')
      .max(1000)
      .openapi({ example: 'Missing edge-case test for expired tokens.' }),
  })
  .openapi('RequestRevisionBody');

export type MilestoneContractIdParam = z.infer<typeof milestoneContractIdParamSchema>;
export type MilestoneIdParam = z.infer<typeof milestoneIdParamSchema>;
export type CreateMilestonesInput = z.infer<typeof createMilestonesBodySchema>;
export type SubmitDeliverableInput = z.infer<typeof submitDeliverableBodySchema>;
export type RequestRevisionInput = z.infer<typeof requestRevisionBodySchema>;

const milestoneDtoSchema = z
  .object({
    _id: z.string(),
    contractId: z.string(),
    order: z.number().int(),
    title: z.string(),
    description: z.string(),
    amountPaise: z.number().int(),
    status: z.enum(['pending', 'submitted', 'revision_requested', 'approved']),
    deliverableUrl: z.string().optional(),
    deliverableNotes: z.string().optional(),
    revisionReason: z.string().optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Milestone');

registry.registerPath({
  method: 'get',
  path: '/contracts/{contractId}/milestones',
  tags: ['Milestones'],
  summary: 'List all milestones for a contract (contract party or admin)',
  security: [{ bearerAuth: [] }],
  request: { params: milestoneContractIdParamSchema },
  responses: {
    200: {
      description: 'Contract milestones',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ milestones: z.array(milestoneDtoSchema) }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'post',
  path: '/contracts/{contractId}/milestones',
  tags: ['Milestones'],
  summary: 'Create milestones for a contract (amounts must sum to agreedPaise)',
  security: [{ bearerAuth: [] }],
  request: {
    params: milestoneContractIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createMilestonesBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Milestones created',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ milestones: z.array(milestoneDtoSchema) }),
          }),
        },
      },
    },
    422: { description: 'Amount sum mismatch', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/milestones/{id}/submit',
  tags: ['Milestones'],
  summary: 'Submit deliverable for a milestone (assigned freelancer only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: milestoneIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: submitDeliverableBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Deliverable submitted',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ milestone: milestoneDtoSchema }) }),
        },
      },
    },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/milestones/{id}/approve',
  tags: ['Milestones'],
  summary: 'Approve a submitted milestone (owning client only)',
  security: [{ bearerAuth: [] }],
  request: { params: milestoneIdParamSchema },
  responses: {
    200: {
      description: 'Milestone approved',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ milestone: milestoneDtoSchema }) }),
        },
      },
    },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/milestones/{id}/request-revision',
  tags: ['Milestones'],
  summary: 'Request revision on a submitted milestone (owning client only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: milestoneIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: requestRevisionBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Revision requested',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ milestone: milestoneDtoSchema }) }),
        },
      },
    },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});
