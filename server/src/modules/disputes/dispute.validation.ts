/**
 * Dispute Zod validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const disputeContractIdParamSchema = z.object({
  contractId: z.string().regex(objectIdRegex, 'Invalid contractId format'),
});

export const disputeIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid disputeId format'),
});

export const openDisputeBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(10, 'Dispute reason must be at least 10 characters')
      .max(2000)
      .openapi({ example: 'Deliverable does not match agreed API contract specification.' }),
  })
  .openapi('OpenDisputeBody');

export const submitEvidenceBodySchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(5, 'Evidence explanation must be at least 5 characters')
      .max(5000)
      .openapi({ example: 'Attached test log showing failing acceptance test.' }),
    uploadId: z.string().regex(objectIdRegex, 'Invalid uploadId format').optional(),
  })
  .openapi('SubmitEvidenceBody');

export const resolveDisputeBodySchema = z
  .object({
    outcome: z
      .enum(['release_to_freelancer', 'refund_to_client', 'resume_contract', 'cancel_contract'])
      .openapi({ example: 'release_to_freelancer' }),
    resolutionNotes: z
      .string()
      .trim()
      .min(5, 'Resolution notes must be at least 5 characters')
      .max(2000)
      .openapi({ example: 'Deliverable matches milestone criteria; releasing funds.' }),
  })
  .openapi('ResolveDisputeBody');

export const listDisputesQuerySchema = z.object({
  status: z.enum(['open', 'under_review', 'resolved']).optional(),
});

export type DisputeContractIdParam = z.infer<typeof disputeContractIdParamSchema>;
export type DisputeIdParam = z.infer<typeof disputeIdParamSchema>;
export type OpenDisputeInput = z.infer<typeof openDisputeBodySchema>;
export type SubmitEvidenceInput = z.infer<typeof submitEvidenceBodySchema>;
export type ResolveDisputeInput = z.infer<typeof resolveDisputeBodySchema>;

const disputeDtoSchema = z
  .object({
    _id: z.string(),
    contractId: z.string(),
    openedBy: z.string(),
    openedByRole: z.enum(['client', 'freelancer']),
    reason: z.string(),
    status: z.enum(['open', 'under_review', 'resolved']),
    evidence: z.array(
      z.object({
        submittedBy: z.string(),
        submittedByRole: z.enum(['client', 'freelancer', 'admin']),
        text: z.string(),
        uploadId: z.string().optional(),
        submittedAt: z.string().datetime(),
      }),
    ),
    outcome: z
      .enum(['release_to_freelancer', 'refund_to_client', 'resume_contract', 'cancel_contract'])
      .optional(),
    resolutionNotes: z.string().optional(),
    resolvedBy: z.string().optional(),
    resolvedAt: z.string().datetime().optional(),
    createdAt: z.string().datetime(),
  })
  .openapi('Dispute');

registry.registerPath({
  method: 'get',
  path: '/disputes',
  tags: ['Disputes'],
  summary: 'List all platform disputes (admin only)',
  security: [{ bearerAuth: [] }],
  request: { query: listDisputesQuerySchema },
  responses: {
    200: {
      description: 'Disputes list',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ disputes: z.array(disputeDtoSchema) }),
          }),
        },
      },
    },
    403: { description: 'Admin role required', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'get',
  path: '/contracts/{contractId}/disputes',
  tags: ['Disputes'],
  summary: 'List disputes for a contract (contract party or admin)',
  security: [{ bearerAuth: [] }],
  request: { params: disputeContractIdParamSchema },
  responses: {
    200: {
      description: 'Contract disputes',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ disputes: z.array(disputeDtoSchema) }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/contracts/{contractId}/disputes',
  tags: ['Disputes'],
  summary: 'Open a dispute on an active contract (client or freelancer party)',
  security: [{ bearerAuth: [] }],
  request: {
    params: disputeContractIdParamSchema,
    body: { required: true, content: { 'application/json': { schema: openDisputeBodySchema } } },
  },
  responses: {
    201: {
      description: 'Dispute opened',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ dispute: disputeDtoSchema }),
          }),
        },
      },
    },
    409: {
      description: 'Contract not active or open dispute already exists',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/disputes/{id}/evidence',
  tags: ['Disputes'],
  summary: 'Submit text evidence (and optional upload reference) to an open dispute',
  security: [{ bearerAuth: [] }],
  request: {
    params: disputeIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: submitEvidenceBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Evidence recorded',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ dispute: disputeDtoSchema }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/disputes/{id}/resolve',
  tags: ['Disputes'],
  summary: 'Admin resolves a dispute with an outcome and resolution notes',
  security: [{ bearerAuth: [] }],
  request: {
    params: disputeIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: resolveDisputeBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Dispute resolved',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ dispute: disputeDtoSchema }),
          }),
        },
      },
    },
    403: {
      description: 'Admin role required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
