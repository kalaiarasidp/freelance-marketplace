/**
 * Project routes — client creates/mutates own projects; all authenticated roles browse/read.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { projectController } from './project.controller';
import {
  createProjectBodySchema,
  editProjectBodySchema,
  listProjectsQuerySchema,
  projectIdParamSchema,
} from './project.validation';

const router = Router();

router.post(
  '/',
  requireAuth,
  requireRole('client'),
  validate({ body: createProjectBodySchema }),
  projectController.create,
);

router.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ query: listProjectsQuerySchema }),
  projectController.list,
);

router.get(
  '/mine',
  requireAuth,
  requireRole('client'),
  projectController.listMine,
);

router.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: projectIdParamSchema }),
  projectController.getOne,
);

router.patch(
  '/:id',
  requireAuth,
  requireRole('client'),
  validate({ params: projectIdParamSchema, body: editProjectBodySchema }),
  projectController.edit,
);

router.patch(
  '/:id/close',
  requireAuth,
  requireRole('client'),
  validate({ params: projectIdParamSchema }),
  projectController.close,
);

router.delete(
  '/:id',
  requireAuth,
  requireRole('client'),
  validate({ params: projectIdParamSchema }),
  projectController.softDelete,
);

export { router as projectRouter };
