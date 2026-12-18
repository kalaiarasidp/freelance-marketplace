/**
 * User validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { authUserSchema, errorResponseSchema } from '../auth/auth.validation';

export const userIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid user ID format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export type UserIdParam = z.infer<typeof userIdParamSchema>;

registry.registerPath({
  method: 'get',
  path: '/users/me',
  tags: ['Users'],
  summary: 'Get authenticated user profile',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Own user profile',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ user: authUserSchema }),
          }),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/users',
  tags: ['Users'],
  summary: 'List all users (admin only)',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'User list',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ users: z.array(authUserSchema) }),
          }),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden (admin role required)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/users/{id}',
  tags: ['Users'],
  summary: 'Get user by ID (owner or admin only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: userIdParamSchema,
  },
  responses: {
    200: {
      description: 'User profile',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ user: authUserSchema }),
          }),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden (not owner or admin)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'User not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
