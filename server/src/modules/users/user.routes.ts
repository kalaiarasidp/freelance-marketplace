/**
 * User routes — every protected route applies requireAuth + requireRole,
 * and service methods enforce resource-level ownership.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { userController } from './user.controller';
import { userIdParamSchema } from './user.validation';

const router = Router();

router.get(
  '/me',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  userController.getProfile,
);

router.get(
  '/',
  requireAuth,
  requireRole('admin'),
  userController.listUsers,
);

router.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: userIdParamSchema }),
  userController.getUserById,
);

export { router as userRouter };
