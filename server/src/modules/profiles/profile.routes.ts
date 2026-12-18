/**
 * Profile routes — only the owner edits; any authenticated user may view public fields.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { profileController } from './profile.controller';
import { profileUserIdParamSchema, upsertProfileBodySchema } from './profile.validation';

const router = Router();

router.get(
  '/me',
  requireAuth,
  requireRole('freelancer', 'client'),
  profileController.getMe,
);

router.put(
  '/me',
  requireAuth,
  requireRole('freelancer', 'client'),
  validate({ body: upsertProfileBodySchema }),
  profileController.upsertMe,
);

router.get(
  '/:userId',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: profileUserIdParamSchema }),
  profileController.getPublicProfile,
);

router.patch(
  '/:userId',
  requireAuth,
  requireRole('freelancer', 'client'),
  validate({ params: profileUserIdParamSchema, body: upsertProfileBodySchema }),
  profileController.updateByUserId,
);

export { router as profileRouter };
