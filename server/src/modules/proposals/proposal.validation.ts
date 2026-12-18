/**
 * Proposal Zod validation schemas + OpenAPI registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const proposalProjectIdParamSchema = z.object({
  projectId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid projectId format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export const proposalIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid proposal ID format')
    .openapi({ example: '507f1f77bcf86cd799439012' }),
});

export const submitProposalBodySchema = z
  .object({
    coverLetter: z
      .string()
      .trim()
      .min(20, 'Cover letter must be at least 20 characters')
      .max(2000)
      .openapi({ example: 'I have 5 years of production TypeScript & MongoDB experience.' }),
    bidPaise: z.number().int('Bid must be integer paise').min(100).openapi({ example: 450000 }),
    estimatedDays: z.number().int().min(1).max(365).openapi({ example: 10 }),
  })
  .openapi('SubmitProposalBody');

export const editProposalBodySchema = z
  .object({
    coverLetter: z.string().trim().min(20).max(2000).optional(),
    bidPaise: z.number().int().min(100).optional(),
    estimatedDays: z.number().int().min(1).max(365).optional(),
  })
  .refine(
    (data) =>
      data.coverLetter !== undefined ||
      data.bidPaise !== undefined ||
      data.estimatedDays !== undefined,
    { message: 'At least one field must be provided to update' },
  )
  .openapi('EditProposalBody');

export type ProposalProjectIdParam = z.infer<typeof proposalProjectIdParamSchema>;
export type ProposalIdParam = z.infer<typeof proposalIdParamSchema>;
export type SubmitProposalInput = z.infer<typeof submitProposalBodySchema>;
export type EditProposalInput = z.infer<typeof editProposalBodySchema>;

const proposalDtoSchema = z
  .object({
    _id: z.string(),
    projectId: z.string(),
    freelancerId: z.string(),
    coverLetter: z.string(),
    bidPaise: z.number().int(),
    estimatedDays: z.number().int(),
    status: z.enum(['pending', 'shortlisted', 'accepted', 'rejected', 'withdrawn']),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Proposal');

registry.registerPath({
  method: 'post',
  path: '/projects/{projectId}/proposals',
  tags: ['Proposals'],
  summary: 'Submit a proposal (freelancer only, once per open project)',
  security: [{ bearerAuth: [] }],
  request: {
    params: proposalProjectIdParamSchema,
    body: { required: true, content: { 'application/json': { schema: submitProposalBodySchema } } },
  },
  responses: {
    201: {
      description: 'Proposal submitted',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ proposal: proposalDtoSchema }) }),
        },
      },
    },
    409: { description: 'Duplicate proposal or closed project', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'get',
  path: '/projects/{projectId}/proposals',
  tags: ['Proposals'],
  summary: 'List proposals for a project (owning client or admin only)',
  security: [{ bearerAuth: [] }],
  request: { params: proposalProjectIdParamSchema },
  responses: {
    200: {
      description: 'Proposals list',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ proposals: z.array(proposalDtoSchema) }) }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/proposals/mine',
  tags: ['Proposals'],
  summary: 'List authenticated freelancer own proposals',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'My proposals',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ proposals: z.array(proposalDtoSchema) }) }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/proposals/{id}',
  tags: ['Proposals'],
  summary: 'Edit a pending proposal (owning freelancer only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: proposalIdParamSchema,
    body: { required: true, content: { 'application/json': { schema: editProposalBodySchema } } },
  },
  responses: {
    200: {
      description: 'Proposal updated',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), data: z.object({ proposal: proposalDtoSchema }) }),
        },
      },
    },
    409: { description: 'Invalid state for edit', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/proposals/{id}/withdraw',
  tags: ['Proposals'],
  summary: 'Withdraw a proposal (owning freelancer only)',
  security: [{ bearerAuth: [] }],
  request: { params: proposalIdParamSchema },
  responses: {
    200: { description: 'Proposal withdrawn', content: { 'application/json': { schema: z.object({ success: z.literal(true), data: z.object({ proposal: proposalDtoSchema }) }) } } },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/proposals/{id}/shortlist',
  tags: ['Proposals'],
  summary: 'Shortlist a pending proposal (owning client only)',
  security: [{ bearerAuth: [] }],
  request: { params: proposalIdParamSchema },
  responses: {
    200: { description: 'Proposal shortlisted', content: { 'application/json': { schema: z.object({ success: z.literal(true), data: z.object({ proposal: proposalDtoSchema }) }) } } },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/proposals/{id}/reject',
  tags: ['Proposals'],
  summary: 'Reject a proposal (owning client only)',
  security: [{ bearerAuth: [] }],
  request: { params: proposalIdParamSchema },
  responses: {
    200: { description: 'Proposal rejected', content: { 'application/json': { schema: z.object({ success: z.literal(true), data: z.object({ proposal: proposalDtoSchema }) }) } } },
    409: { description: 'Invalid state transition', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/proposals/{id}/accept',
  tags: ['Proposals'],
  summary: 'Accept one proposal atomically, reject others, start contract & move project in_progress',
  security: [{ bearerAuth: [] }],
  request: { params: proposalIdParamSchema },
  responses: {
    200: {
      description: 'Proposal accepted and contract created',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({
              proposal: proposalDtoSchema,
              contract: z.object({ _id: z.string(), status: z.string() }),
            }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Project already contracted or invalid proposal state', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});
