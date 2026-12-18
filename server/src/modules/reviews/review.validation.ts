/**
 * Review & reputation Zod validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const reviewContractIdParamSchema = z.object({
  contractId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format'),
});

export const reputationUserIdParamSchema = z.object({
  userId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid userId format'),
});

export const submitReviewBodySchema = z
  .object({
    rating: z.number().int().min(1).max(5).openapi({ example: 5 }),
    comment: z
      .string()
      .trim()
      .min(5, 'Review comment must be at least 5 characters')
      .max(1000)
      .openapi({ example: 'Delivered ahead of schedule with comprehensive tests.' }),
    onTimeDelivery: z.boolean().default(true).openapi({ example: true }),
  })
  .openapi('SubmitReviewBody');

export type ReviewContractIdParam = z.infer<typeof reviewContractIdParamSchema>;
export type ReputationUserIdParam = z.infer<typeof reputationUserIdParamSchema>;
export type SubmitReviewInput = z.infer<typeof submitReviewBodySchema>;

const reviewDtoSchema = z
  .object({
    _id: z.string(),
    contractId: z.string(),
    projectId: z.string(),
    reviewerId: z.string(),
    revieweeId: z.string(),
    rating: z.number().int(),
    comment: z.string(),
    onTimeDelivery: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .openapi('Review');

const reputationSummarySchema = z
  .object({
    userId: z.string(),
    reviewCount: z.number().int(),
    avgRating: z.number(),
    reputation: z.object({
      score01: z.number(),
      score100: z.number(),
      breakdown: z.object({
        bayesianRating: z.number(),
        bayesianNorm: z.number(),
        onTimeRate: z.number(),
        cancellationRate: z.number(),
        reliabilityComponent: z.number(),
        disputeComponent: z.number(),
      }),
    }),
  })
  .openapi('ReputationSummary');

registry.registerPath({
  method: 'get',
  path: '/contracts/{contractId}/reviews',
  tags: ['Reviews'],
  summary: 'List verified reviews submitted for a contract (contract parties or admin)',
  security: [{ bearerAuth: [] }],
  request: { params: reviewContractIdParamSchema },
  responses: {
    200: {
      description: 'Contract reviews',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ reviews: z.array(reviewDtoSchema) }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/contracts/{contractId}/reviews',
  tags: ['Reviews'],
  summary: 'Submit a verified review for a completed contract (one per party)',
  security: [{ bearerAuth: [] }],
  request: {
    params: reviewContractIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: submitReviewBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Review created',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ review: reviewDtoSchema }),
          }),
        },
      },
    },
    409: {
      description: 'Contract not completed or duplicate review',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/users/{userId}/reputation',
  tags: ['Reviews'],
  summary: 'Compute verified Bayesian + delivery/cancellation/dispute reputation score',
  security: [{ bearerAuth: [] }],
  request: { params: reputationUserIdParamSchema },
  responses: {
    200: {
      description: 'Reputation score and breakdown',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: reputationSummarySchema,
          }),
        },
      },
    },
  },
});
