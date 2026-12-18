/**
 * Notifications module — persisted in-app notifications created by background
 * jobs, with REST read/mark-read endpoints and real-time push hook.
 */
import { Request, Response, Router } from 'express';
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { ApiResponse, JwtPayload } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership } from '../../utils/ownership';
import { errorResponseSchema } from '../auth/auth.validation';
import { INotification, Notification } from '../jobs/jobEffects.model';

export type NotificationPushFn = (userId: string, notification: INotification) => void;

let pushHandler: NotificationPushFn | null = null;

export function setNotificationPushHandler(fn: NotificationPushFn | null): void {
  pushHandler = fn;
}

export function emitNotificationPush(userId: string, notification: INotification): void {
  if (pushHandler) {
    pushHandler(userId, notification);
  }
}

export const notificationIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid notification ID'),
});

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const notificationRepository = {
  async findByUserPaginated(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ notifications: INotification[]; total: number; unreadCount: number }> {
    const skip = (page - 1) * limit;
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      Notification.countDocuments({ userId }),
      Notification.countDocuments({ userId, read: false }),
    ]);
    return { notifications, total, unreadCount };
  },

  async findById(id: string): Promise<INotification | null> {
    return Notification.findById(id);
  },

  async markRead(id: string): Promise<INotification | null> {
    return Notification.findByIdAndUpdate(id, { $set: { read: true } }, { new: true });
  },
};

export const notificationService = {
  async listMine(
    actor: JwtPayload,
    page: number,
    limit: number,
  ) {
    const { notifications, total, unreadCount } = await notificationRepository.findByUserPaginated(
      actor.sub,
      page,
      limit,
    );
    return {
      notifications,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasNext: page * limit < total,
        hasPrev: page > 1 && total > 0,
        unreadCount,
      },
    };
  },

  async markAsRead(notificationId: string, actor: JwtPayload): Promise<INotification> {
    const doc = await notificationRepository.findById(notificationId);
    if (!doc) {
      throw new HttpError(404, 'Notification not found');
    }

    assertOwnership(doc.userId, actor, {
      allowAdmin: false,
      message: 'Only the notification recipient can mark it read',
    });

    const updated = await notificationRepository.markRead(notificationId);
    if (!updated) {
      throw new HttpError(404, 'Notification not found');
    }
    return updated;
  },
};

const notificationController = {
  listMine: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { page, limit } = req.query as unknown as z.infer<typeof listNotificationsQuerySchema>;
    const result = await notificationService.listMine(req.user!, page, limit);
    res.status(200).json({
      success: true,
      data: result.notifications,
      pagination: result.pagination,
    });
  }),

  markRead: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as z.infer<typeof notificationIdParamSchema>;
    const notification = await notificationService.markAsRead(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { notification },
      message: 'Notification marked read',
    };
    res.status(200).json(response);
  }),
};

const notificationDtoSchema = z
  .object({
    _id: z.string(),
    userId: z.string(),
    type: z.string(),
    title: z.string(),
    body: z.string(),
    metadata: z.record(z.unknown()).optional(),
    read: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .openapi('Notification');

registry.registerPath({
  method: 'get',
  path: '/notifications',
  tags: ['Notifications'],
  summary: 'List persisted in-app notifications for authenticated user',
  security: [{ bearerAuth: [] }],
  request: { query: listNotificationsQuerySchema },
  responses: {
    200: {
      description: 'Paginated notifications',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.array(notificationDtoSchema),
            pagination: z.object({
              page: z.number().int(),
              limit: z.number().int(),
              total: z.number().int(),
              totalPages: z.number().int(),
              hasNext: z.boolean(),
              hasPrev: z.boolean(),
              unreadCount: z.number().int(),
            }),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/notifications/{id}/read',
  tags: ['Notifications'],
  summary: 'Mark own notification as read',
  security: [{ bearerAuth: [] }],
  request: { params: notificationIdParamSchema },
  responses: {
    200: {
      description: 'Marked read',
      content: {
        'application/json': {
          schema: z.object({
            success: z.literal(true),
            data: z.object({ notification: notificationDtoSchema }),
          }),
        },
      },
    },
    403: { description: 'Forbidden', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const notificationRouter = Router();

notificationRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ query: listNotificationsQuerySchema }),
  notificationController.listMine,
);

notificationRouter.patch(
  '/:id/read',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: notificationIdParamSchema }),
  notificationController.markRead,
);

export { notificationRouter };
