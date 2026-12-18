/**
 * Contract Zod validation schemas + OpenAPI registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const contractIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid contract ID format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export const contractTransitionBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .default({})
  .openapi('ContractTransitionBody');

export type ContractIdParam = z.infer<typeof contractIdParamSchema>;
export type ContractTransitionBody = z.infer<typeof contractTransitionBodySchema>;

export const contractDtoSchema = z
  .object({
    _id: z.string(),
    projectId: z.string(),
    proposalId: z.string().optional(),
    gigOrder: z.object({
      gigId: z.string(),
      title: z.string(),
      brief: z.string(),
      dueAt: z.string().datetime(),
    }).optional(),
    clientId: z.string(),
    freelancerId: z.string(),
    agreedPaise: z.number().int(),
    status: z.enum(['active', 'completed', 'disputed', 'cancelled']),
    history: z.array(
      z.object({
        fromStatus: z.enum(['active', 'completed', 'disputed', 'cancelled']).nullable(),
        toStatus: z.enum(['active', 'completed', 'disputed', 'cancelled']),
        changedBy: z.string(),
        changedByRole: z.enum(['client', 'freelancer', 'admin']),
        reason: z.string().optional(),
        changedAt: z.string().datetime(),
      }),
    ),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Contract');

registry.registerPath({
  method: 'get',
  path: '/contracts/mine',
  tags: ['Contracts'],
  summary: 'List all contracts where the authenticated user is client or freelancer',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'My contracts list',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ contracts: z.array(contractDtoSchema) }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/contracts/{id}',
  tags: ['Contracts'],
  summary: 'Get contract details and state history (party or admin only)',
  security: [{ bearerAuth: [] }],
  request: { params: contractIdParamSchema },
  responses: {
    200: {
      description: 'Contract details',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ contract: contractDtoSchema }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Not found', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/contracts/{id}/complete',
  tags: ['Contracts'],
  summary: 'Mark an active contract completed (owning client only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: contractIdParamSchema,
    body: {
      required: false,
      content: { 'application/json': { schema: contractTransitionBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Contract completed',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ contract: contractDtoSchema }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/contracts/{id}/cancel',
  tags: ['Contracts'],
  summary: 'Cancel an active or disputed contract (admin only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: contractIdParamSchema,
    body: {
      required: false,
      content: { 'application/json': { schema: contractTransitionBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Contract cancelled',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ contract: contractDtoSchema }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});
