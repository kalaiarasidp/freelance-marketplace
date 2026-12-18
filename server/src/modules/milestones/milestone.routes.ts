/**
 * Milestone routes — nested under /api/contracts/:contractId/milestones and /api/milestones.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { milestoneController } from './milestone.controller';
import {
  createMilestonesBodySchema,
  milestoneContractIdParamSchema,
  milestoneIdParamSchema,
  requestRevisionBodySchema,
  submitDeliverableBodySchema,
} from './milestone.validation';

const contractMilestonesRouter = Router({ mergeParams: true });

contractMilestonesRouter.post(
  '/',
  requireAuth,
  requireRole('client'),
  validate({ params: milestoneContractIdParamSchema, body: createMilestonesBodySchema }),
  milestoneController.createForContract,
);

contractMilestonesRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: milestoneContractIdParamSchema }),
  milestoneController.listForContract,
);

const milestoneRouter = Router();

milestoneRouter.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: milestoneIdParamSchema }),
  milestoneController.getOne,
);

milestoneRouter.patch(
  '/:id/submit',
  requireAuth,
  requireRole('freelancer'),
  validate({ params: milestoneIdParamSchema, body: submitDeliverableBodySchema }),
  milestoneController.submitDeliverable,
);

milestoneRouter.patch(
  '/:id/approve',
  requireAuth,
  requireRole('client'),
  validate({ params: milestoneIdParamSchema }),
  milestoneController.approve,
);

milestoneRouter.patch(
  '/:id/request-revision',
  requireAuth,
  requireRole('client'),
  validate({ params: milestoneIdParamSchema, body: requestRevisionBodySchema }),
  milestoneController.requestRevision,
);

export { contractMilestonesRouter, milestoneRouter };
