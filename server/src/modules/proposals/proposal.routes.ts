/**
 * Proposal routes — nested under /api/projects/:projectId/proposals and /api/proposals.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { proposalController } from './proposal.controller';
import {
  editProposalBodySchema,
  proposalIdParamSchema,
  proposalProjectIdParamSchema,
  submitProposalBodySchema,
} from './proposal.validation';

const projectProposalsRouter = Router({ mergeParams: true });

projectProposalsRouter.post(
  '/',
  requireAuth,
  requireRole('freelancer'),
  validate({ params: proposalProjectIdParamSchema, body: submitProposalBodySchema }),
  proposalController.submit,
);

projectProposalsRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'admin'),
  validate({ params: proposalProjectIdParamSchema }),
  proposalController.listForProject,
);

const proposalRouter = Router();

proposalRouter.get(
  '/mine',
  requireAuth,
  requireRole('freelancer'),
  proposalController.listMine,
);

proposalRouter.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: proposalIdParamSchema }),
  proposalController.getOne,
);

proposalRouter.patch(
  '/:id',
  requireAuth,
  requireRole('freelancer'),
  validate({ params: proposalIdParamSchema, body: editProposalBodySchema }),
  proposalController.edit,
);

proposalRouter.patch(
  '/:id/withdraw',
  requireAuth,
  requireRole('freelancer'),
  validate({ params: proposalIdParamSchema }),
  proposalController.withdraw,
);

proposalRouter.patch(
  '/:id/shortlist',
  requireAuth,
  requireRole('client'),
  validate({ params: proposalIdParamSchema }),
  proposalController.shortlist,
);

proposalRouter.patch(
  '/:id/reject',
  requireAuth,
  requireRole('client'),
  validate({ params: proposalIdParamSchema }),
  proposalController.reject,
);

proposalRouter.patch(
  '/:id/accept',
  requireAuth,
  requireRole('client'),
  validate({ params: proposalIdParamSchema }),
  proposalController.accept,
);

export { projectProposalsRouter, proposalRouter };
