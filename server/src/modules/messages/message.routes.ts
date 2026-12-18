/**
 * Message routes — nested under /api/contracts/:contractId/messages.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { messageController } from './message.controller';
import {
  listMessagesQuerySchema,
  messageContractIdParamSchema,
  messageReadParamSchema,
} from './message.validation';

const contractMessagesRouter = Router({ mergeParams: true });

contractMessagesRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer'),
  validate({
    params: messageContractIdParamSchema,
    query: listMessagesQuerySchema,
  }),
  messageController.getHistory,
);

contractMessagesRouter.patch(
  '/:messageId/read',
  requireAuth,
  requireRole('client', 'freelancer'),
  validate({ params: messageReadParamSchema }),
  messageController.markRead,
);

export { contractMessagesRouter };
