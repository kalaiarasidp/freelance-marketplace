/**
 * Message Zod validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const messageContractIdParamSchema = z.object({
  contractId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format')
    .openapi({ example: '507f1f77bcf86cd799439011' }),
});

export const messageReadParamSchema = z.object({
  contractId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format'),
  messageId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid messageId format'),
});

export const sendMessageBodySchema = z.object({
  contractId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format'),
  body: z.string().trim().min(1, 'Message cannot be empty').max(2000),
});

export const listMessagesQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  /** Optional message _id cursor to fetch only missed messages created after it. */
  afterId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid afterId cursor')
    .optional(),
});

export type MessageContractIdParam = z.infer<typeof messageContractIdParamSchema>;
export type MessageReadParam = z.infer<typeof messageReadParamSchema>;
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

const messageDtoSchema = z
  .object({
    _id: z.string(),
    contractId: z.string(),
    senderId: z.string(),
    body: z.string(),
    readBy: z.array(
      z.object({
        userId: z.string(),
        readAt: z.string().datetime(),
      }),
    ),
    createdAt: z.string().datetime(),
  })
  .openapi('Message');

registry.registerPath({
  method: 'get',
  path: '/contracts/{contractId}/messages',
  tags: ['Messages'],
  summary: 'Get paginated message history for a contract (two parties only)',
  security: [{ bearerAuth: [] }],
  request: {
    params: messageContractIdParamSchema,
    query: listMessagesQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated contract messages',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.array(messageDtoSchema),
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
    403: { description: 'Forbidden (contract parties only)', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Contract not found', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/contracts/{contractId}/messages/{messageId}/read',
  tags: ['Messages'],
  summary: 'Mark a contract message as read (two parties only)',
  security: [{ bearerAuth: [] }],
  request: { params: messageReadParamSchema },
  responses: {
    200: {
      description: 'Read receipt recorded',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ message: messageDtoSchema }),
          }),
        },
      },
    },
  },
});
