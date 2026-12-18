/**
 * Matching Zod validation schemas + OpenAPI path registration.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const matchingProjectIdParamSchema = z.object({
  projectId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid projectId format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export const recommendedFreelancersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export type MatchingProjectIdParam = z.infer<typeof matchingProjectIdParamSchema>;
export type RecommendedFreelancersQuery = z.infer<typeof recommendedFreelancersQuerySchema>;

registry.registerPath({
  method: 'get',
  path: '/projects/{projectId}/recommended-freelancers',
  tags: ['Matching'],
  summary:
    'Get paginated recommended freelancers with factor explanations & feasibility (owning client only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: matchingProjectIdParamSchema,
    query: recommendedFreelancersQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated matching recommendations',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.array(z.record(z.unknown())),
            pagination: z.object({
              page: z.number().int(),
              limit: z.number().int(),
              total: z.number().int(),
              totalPages: z.number().int(),
              hasNext: z.boolean(),
              hasPrev: z.boolean(),
            }),
          }),
        },
      },
    },
    403: { description: 'Forbidden (owning client only)', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Project not found', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});
