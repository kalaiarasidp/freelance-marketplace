/**
 * Project Zod validation schemas + OpenAPI registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { ALLOWED_CATEGORIES, ALLOWED_SKILLS } from '../../constants/skills';
import { errorResponseSchema } from '../auth/auth.validation';

export const projectIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid project ID format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

const futureDateSchema = z.coerce
  .date()
  .refine((d) => d.getTime() > Date.now(), { message: 'Deadline must be in the future' });

export const createProjectBodySchema = z
  .object({
    title: z.string().trim().min(5).max(200).openapi({ example: 'Build React SaaS Dashboard' }),
    description: z
      .string()
      .trim()
      .min(20)
      .max(5000)
      .openapi({ example: 'Need an experienced TypeScript engineer to build analytics views.' }),
    requiredSkills: z
      .array(z.enum(ALLOWED_SKILLS))
      .min(1)
      .max(10)
      .transform((arr) => Array.from(new Set(arr)))
      .openapi({ example: ['react', 'typescript'] }),
    category: z.enum(ALLOWED_CATEGORIES).openapi({ example: 'web-development' }),
    budgetMinPaise: z.number().int().min(100).openapi({ example: 500000 }),
    budgetMaxPaise: z.number().int().min(100).openapi({ example: 1200000 }),
    deadline: futureDateSchema.openapi({ example: '2027-01-15T00:00:00.000Z' }),
  })
  .refine((data) => data.budgetMaxPaise >= data.budgetMinPaise, {
    message: 'budgetMaxPaise must be greater than or equal to budgetMinPaise',
    path: ['budgetMaxPaise'],
  })
  .openapi('CreateProjectBody');

export const editProjectBodySchema = z
  .object({
    title: z.string().trim().min(5).max(200).optional(),
    description: z.string().trim().min(20).max(5000).optional(),
    requiredSkills: z
      .array(z.enum(ALLOWED_SKILLS))
      .min(1)
      .max(10)
      .transform((arr) => Array.from(new Set(arr)))
      .optional(),
    category: z.enum(ALLOWED_CATEGORIES).optional(),
    budgetMinPaise: z.number().int().min(100).optional(),
    budgetMaxPaise: z.number().int().min(100).optional(),
    deadline: futureDateSchema.optional(),
  })
  .refine(
    (data) => {
      if (data.budgetMinPaise !== undefined && data.budgetMaxPaise !== undefined) {
        return data.budgetMaxPaise >= data.budgetMinPaise;
      }
      return true;
    },
    {
      message: 'budgetMaxPaise must be greater than or equal to budgetMinPaise',
      path: ['budgetMaxPaise'],
    },
  )
  .openapi('EditProjectBody');

const skillsQuerySchema = z.preprocess((val) => {
  if (val === undefined || val === '') return undefined;
  const items = Array.isArray(val) ? val : [val];
  return items
    .flatMap((v) => String(v).split(','))
    .map((s) => s.trim())
    .filter(Boolean);
}, z.array(z.enum(ALLOWED_SKILLS)).optional());

export const listProjectsQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    skills: skillsQuerySchema,
    category: z.enum(ALLOWED_CATEGORIES).optional(),
    status: z.enum(['open', 'closed', 'in_progress', 'completed']).default('open'),
    minBudgetPaise: z.coerce.number().int().min(0).optional(),
    maxBudgetPaise: z.coerce.number().int().min(0).optional(),
    deadlineBefore: z.coerce.date().optional(),
    deadlineAfter: z.coerce.date().optional(),
    sort: z.enum(['newest', 'budget', 'relevance']).default('newest'),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).optional(),
  })
  .refine(
    (q) => {
      if (q.minBudgetPaise !== undefined && q.maxBudgetPaise !== undefined) {
        return q.maxBudgetPaise >= q.minBudgetPaise;
      }
      return true;
    },
    {
      message: 'maxBudgetPaise must be >= minBudgetPaise',
      path: ['maxBudgetPaise'],
    },
  );

export type ProjectIdParam = z.infer<typeof projectIdParamSchema>;
export type CreateProjectInput = z.infer<typeof createProjectBodySchema>;
export type EditProjectInput = z.infer<typeof editProjectBodySchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

const projectDtoSchema = z
  .object({
    _id: z.string(),
    clientId: z.string(),
    title: z.string(),
    description: z.string(),
    requiredSkills: z.array(z.enum(ALLOWED_SKILLS)),
    category: z.enum(ALLOWED_CATEGORIES),
    budgetMinPaise: z.number().int(),
    budgetMaxPaise: z.number().int(),
    deadline: z.string().datetime(),
    status: z.enum(['open', 'closed', 'in_progress', 'completed']),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Project');

registry.registerPath({
  method: 'post',
  path: '/projects',
  tags: ['Projects'],
  summary: 'Create a project (client only)',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createProjectBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Project created',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ project: projectDtoSchema }),
          }),
        },
      },
    },
    400: { description: 'Validation error', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Client role required', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

export const listProjectsOpenApiQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  skills: z.string().optional().openapi({ example: 'react,typescript' }),
  category: z.enum(ALLOWED_CATEGORIES).optional(),
  status: z.enum(['open', 'closed', 'in_progress', 'completed']).optional(),
  minBudgetPaise: z.coerce.number().int().min(0).optional(),
  maxBudgetPaise: z.coerce.number().int().min(0).optional(),
  deadlineBefore: z.string().datetime().optional(),
  deadlineAfter: z.string().datetime().optional(),
  sort: z.enum(['newest', 'budget', 'relevance']).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).optional(),
});

registry.registerPath({
  method: 'get',
  path: '/projects',
  tags: ['Projects'],
  summary: 'Search, filter, sort, and cursor-paginate projects',
  security: [{ bearerAuth: [] }],
  request: {
    query: listProjectsOpenApiQuerySchema,
  },
  responses: {
    200: {
      description: 'Cursor-paginated projects',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.array(projectDtoSchema),
            pagination: z.object({
              limit: z.number().int(),
              hasNext: z.boolean(),
              nextCursor: z.string().nullable(),
            }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/projects/mine',
  tags: ['Projects'],
  summary: 'List all non-deleted projects owned by the authenticated client',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Client projects list',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ projects: z.array(projectDtoSchema) }),
          }),
        },
      },
    },
    403: { description: 'Client role required', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'get',
  path: '/projects/{id}',
  tags: ['Projects'],
  summary: 'Get a single project by ID',
  security: [{ bearerAuth: [] }],
  request: { params: projectIdParamSchema },
  responses: {
    200: {
      description: 'Project details',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ project: projectDtoSchema }),
          }),
        },
      },
    },
    404: { description: 'Not found', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/projects/{id}',
  tags: ['Projects'],
  summary: 'Edit an open project with no contract (owning client only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: projectIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: editProjectBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Project updated',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ project: projectDtoSchema }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Project closed or contract exists', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/projects/{id}/close',
  tags: ['Projects'],
  summary: 'Close an open project (owning client only)',
  security: [{ bearerAuth: [] }],
  request: { params: projectIdParamSchema },
  responses: {
    200: {
      description: 'Project closed',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ project: projectDtoSchema }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'delete',
  path: '/projects/{id}',
  tags: ['Projects'],
  summary: 'Soft-delete a project (owning client only)',
  security: [{ bearerAuth: [] }],
  request: { params: projectIdParamSchema },
  responses: {
    200: {
      description: 'Project soft-deleted',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), message: z.string() }),
        },
      },
    },
  },
});
