/**
 * Admin-only audit log read endpoint + OpenAPI path registration.
 */
import { Request, Response, Router } from 'express';
import { registry } from '../../config/openapi';
import { z } from '../../lib/zod';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { errorResponseSchema } from '../auth/auth.validation';
import { auditService } from './audit.service';

export const listAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  entityType: z.string().trim().min(1).max(50).optional(),
  action: z.string().trim().min(1).max(80).optional(),
});

const auditLogDtoSchema = z
  .object({
    _id: z.string(),
    actorId: z.string(),
    actorRole: z.enum(['client', 'freelancer', 'admin', 'system']),
    action: z.string(),
    entityType: z.string(),
    entityId: z.string(),
    before: z.record(z.unknown()).nullable(),
    after: z.record(z.unknown()).nullable(),
    timestamp: z.string().datetime(),
    requestId: z.string(),
  })
  .openapi('AuditLog');

registry.registerPath({
  method: 'get',
  path: '/audit-logs',
  tags: ['Audit (Admin)'],
  summary: 'List recent append-only audit log entries (admin only)',
  security: [{ bearerAuth: [] }],
  request: { query: listAuditLogsQuerySchema },
  responses: {
    200: {
      description: 'Recent audit log entries',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ logs: z.array(auditLogDtoSchema) }),
          }),
        },
      },
    },
    403: { description: 'Admin role required', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const auditRouter = Router();

auditRouter.get(
  '/',
  requireAuth,
  requireRole('admin'),
  validate({ query: listAuditLogsQuerySchema }),
  asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const query = req.query as unknown as z.infer<typeof listAuditLogsQuerySchema>;
    const logs = await auditService.listRecent(query);
    res.status(200).json({ success: true, data: { logs } });
  }),
);

export { auditRouter };
