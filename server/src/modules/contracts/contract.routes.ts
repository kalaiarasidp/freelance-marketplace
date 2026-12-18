/**
 * Contract routes — complete (owning client), cancel (admin), getOne (party/admin).
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { contractController } from './contract.controller';
import { contractIdParamSchema, contractTransitionBodySchema } from './contract.validation';

const router = Router();

router.get(
  '/mine',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  contractController.listMine,
);

router.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: contractIdParamSchema }),
  contractController.getOne,
);

router.patch(
  '/:id/complete',
  requireAuth,
  requireRole('client'),
  validate({ params: contractIdParamSchema, body: contractTransitionBodySchema }),
  contractController.complete,
);

router.patch(
  '/:id/cancel',
  requireAuth,
  requireRole('admin'),
  validate({ params: contractIdParamSchema, body: contractTransitionBodySchema }),
  contractController.cancel,
);

export { router as contractRouter };
