/**
 * Matching routes — mounted at /api/projects/:projectId/recommended-freelancers.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { matchingController } from './matching.controller';
import {
  matchingProjectIdParamSchema,
  recommendedFreelancersQuerySchema,
} from './matching.validation';

const projectMatchingRouter = Router({ mergeParams: true });

projectMatchingRouter.get(
  '/',
  requireAuth,
  requireRole('client'),
  validate({
    params: matchingProjectIdParamSchema,
    query: recommendedFreelancersQuerySchema,
  }),
  matchingController.getRecommendedFreelancers,
);

export { projectMatchingRouter };
