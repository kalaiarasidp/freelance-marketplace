/**
 * Profile Zod validation schemas + OpenAPI registrations.
 * Skills strictly validate against ALLOWED_SKILLS (no free text allowed).
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { ALLOWED_SKILLS } from '../../constants/skills';
import { errorResponseSchema } from '../auth/auth.validation';

export const profileUserIdParamSchema = z.object({
  userId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid userId format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

const portfolioUrlSchema = z
  .string()
  .url('Portfolio link must be a valid URL')
  .refine((u) => u.startsWith('http://') || u.startsWith('https://'), {
    message: 'Portfolio URL must use http or https',
  });

export const freelancerProfileBodySchema = z
  .object({
    bio: z.string().trim().max(1000).optional(),
    skills: z
      .array(z.enum(ALLOWED_SKILLS))
      .min(1, 'Select at least one skill')
      .max(15)
      .transform((arr) => Array.from(new Set(arr)))
      .openapi({ example: ['typescript', 'react', 'nodejs'] }),
    ratePaise: z
      .number()
      .int('Rate must be integer paise')
      .min(100, 'Minimum rate is 100 paise')
      .openapi({ example: 150000 }),
    availability: z.enum(['available', 'busy', 'unavailable']).openapi({ example: 'available' }),
    weeklyCapacityHours: z.number().int().min(1).max(80).openapi({ example: 30 }),
    portfolioLinks: z
      .array(portfolioUrlSchema)
      .max(10)
      .default([])
      .openapi({ example: ['https://github.com/alice'] }),
  })
  .openapi('FreelancerProfileBody');

export const clientProfileBodySchema = z
  .object({
    bio: z.string().trim().max(1000).optional(),
    companyName: z.string().trim().min(2).max(120).openapi({ example: 'Acme Labs' }),
    companyWebsite: portfolioUrlSchema.optional().openapi({ example: 'https://acme.example.com' }),
    industry: z.string().trim().min(2).max(80).openapi({ example: 'FinTech' }),
    companySize: z.enum(['solo', '2-10', '11-50', '51-200', '200+']).openapi({ example: '11-50' }),
    companyDescription: z.string().trim().max(1000).optional(),
  })
  .openapi('ClientProfileBody');

export const upsertProfileBodySchema = z.union([
  freelancerProfileBodySchema,
  clientProfileBodySchema,
]);

export type FreelancerProfileInput = z.infer<typeof freelancerProfileBodySchema>;
export type ClientProfileInput = z.infer<typeof clientProfileBodySchema>;
export type ProfileUserIdParam = z.infer<typeof profileUserIdParamSchema>;

const publicProfileSchema = z
  .object({
    userId: z.string(),
    profileType: z.enum(['freelancer', 'client']),
    bio: z.string().optional(),
    freelancer: freelancerProfileBodySchema.optional(),
    client: clientProfileBodySchema.optional(),
    updatedAt: z.string().datetime(),
  })
  .openapi('PublicProfile');

registry.registerPath({
  method: 'get',
  path: '/profiles/me',
  tags: ['Profiles'],
  summary: 'Fetch the authenticated user own profile',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Own profile',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ profile: publicProfileSchema }),
          }),
        },
      },
    },
    404: {
      description: 'Profile not created yet',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'put',
  path: '/profiles/me',
  tags: ['Profiles'],
  summary: 'Create or update the authenticated user profile',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: upsertProfileBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Profile saved',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ profile: publicProfileSchema }),
          }),
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/profiles/{userId}',
  tags: ['Profiles'],
  summary: 'View public profile fields for any user (authenticated)',
  security: [{ bearerAuth: [] }],
  request: { params: profileUserIdParamSchema },
  responses: {
    200: {
      description: 'Public profile',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ profile: publicProfileSchema }),
          }),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Profile not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/profiles/{userId}',
  tags: ['Profiles'],
  summary: 'Update a profile by userId (owner only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: profileUserIdParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: upsertProfileBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Profile updated',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ profile: publicProfileSchema }),
          }),
        },
      },
    },
    403: {
      description: 'Forbidden (only owner may edit)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
