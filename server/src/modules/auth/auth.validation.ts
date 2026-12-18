/**
 * Auth validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';

export const registerBodySchema = z
  .object({
    name: z.string().trim().min(2).max(100).openapi({ example: 'Alice Dev' }),
    email: z.string().trim().email().toLowerCase().openapi({ example: 'alice@example.com' }),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(72, 'Password exceeds bcrypt limit')
      .openapi({ example: 'SecurePass123' }),
    // Admin is never self-assignable.
    role: z.enum(['client', 'freelancer']).openapi({ example: 'freelancer' }),
  })
  .openapi('RegisterBody');

export const loginBodySchema = z
  .object({
    email: z.string().trim().email().toLowerCase().openapi({ example: 'alice@example.com' }),
    password: z.string().min(1).openapi({ example: 'SecurePass123' }),
  })
  .openapi('LoginBody');

export type RegisterBodyInput = z.infer<typeof registerBodySchema>;
export type LoginBodyInput = z.infer<typeof loginBodySchema>;

export const authUserSchema = z
  .object({
    _id: z.string().openapi({ example: '507f1f77bcf86cd799439011' }),
    name: z.string().openapi({ example: 'Alice Dev' }),
    email: z.string().openapi({ example: 'alice@example.com' }),
    role: z.enum(['client', 'freelancer', 'admin']),
    walletPaise: z.number().int().openapi({ example: 0 }),
    createdAt: z.string().datetime().openapi({ example: '2026-11-26T00:00:00.000Z' }),
  })
  .openapi('User');

export const errorResponseSchema = z
  .object({
    success: z.literal(false),
    message: z.string(),
    code: z.string(),
    requestId: z.string(),
    details: z.record(z.array(z.string())).optional(),
  })
  .openapi('ErrorResponse');

const authSuccessSchema = z
  .object({
    success: z.literal(true),
    data: z.object({
      accessToken: z.string().openapi({ example: 'eyJhbGciOiJIUzI1NiJ9...' }),
      user: authUserSchema,
    }),
    message: z.string().optional(),
  })
  .openapi('AuthSuccess');

registry.registerPath({
  method: 'post',
  path: '/auth/register',
  tags: ['Auth'],
  summary: 'Register a client or freelancer account',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: registerBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Registered; access token returned and refresh cookie set',
      content: { 'application/json': { schema: authSuccessSchema } },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Email already registered',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Rate limit exceeded',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/auth/login',
  tags: ['Auth'],
  summary: 'Authenticate and receive 15m access token + refresh cookie',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: loginBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Login successful',
      content: { 'application/json': { schema: authSuccessSchema } },
    },
    401: {
      description: 'Invalid credentials',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Rate limit exceeded',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/auth/refresh',
  tags: ['Auth'],
  summary: 'Rotate refresh token cookie and issue a new 15m access token',
  responses: {
    200: {
      description: 'Tokens rotated',
      content: { 'application/json': { schema: authSuccessSchema } },
    },
    401: {
      description: 'Missing, expired, or reused refresh token',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/auth/logout',
  tags: ['Auth'],
  summary: 'Logout current session (revokes token family and clears cookie)',
  responses: {
    200: {
      description: 'Logged out',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), message: z.string() }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/auth/logout-all',
  tags: ['Auth'],
  summary: 'Logout from all sessions/devices for the authenticated user',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'All sessions revoked',
      content: {
        'application/json': {
          schema: z.object({ success: z.literal(true), message: z.string() }),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
