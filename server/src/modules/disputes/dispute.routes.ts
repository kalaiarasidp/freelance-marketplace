/**
 * Dispute controller & routes.
 */
import { Request, Response, Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { disputeService } from './dispute.service';
import {
  DisputeContractIdParam,
  disputeContractIdParamSchema,
  DisputeIdParam,
  disputeIdParamSchema,
  listDisputesQuerySchema,
  OpenDisputeInput,
  openDisputeBodySchema,
  ResolveDisputeInput,
  resolveDisputeBodySchema,
  SubmitEvidenceInput,
  submitEvidenceBodySchema,
} from './dispute.validation';

export const disputeController = {
  open: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as DisputeContractIdParam;
    const dispute = await disputeService.openForContract(
      contractId,
      req.user!,
      req.body as OpenDisputeInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { dispute },
      message: 'Dispute opened',
    };
    res.status(201).json(response);
  }),

  listForContract: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as DisputeContractIdParam;
    const disputes = await disputeService.listForContract(contractId, req.user!);
    const response: ApiResponse = { success: true, data: { disputes } };
    res.status(200).json(response);
  }),

  listAllAdmin: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { status } = req.query as { status?: 'open' | 'under_review' | 'resolved' };
    const disputes = await disputeService.listAllForAdmin(req.user!, status);
    const response: ApiResponse = { success: true, data: { disputes } };
    res.status(200).json(response);
  }),

  getOne: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as DisputeIdParam;
    const dispute = await disputeService.getById(id, req.user!);
    const response: ApiResponse = { success: true, data: { dispute } };
    res.status(200).json(response);
  }),

  submitEvidence: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as DisputeIdParam;
    const dispute = await disputeService.submitEvidence(
      id,
      req.user!,
      req.body as SubmitEvidenceInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { dispute },
      message: 'Evidence submitted',
    };
    res.status(200).json(response);
  }),

  resolve: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as DisputeIdParam;
    const dispute = await disputeService.resolve(
      id,
      req.user!,
      req.body as ResolveDisputeInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { dispute },
      message: 'Dispute resolved',
    };
    res.status(200).json(response);
  }),
};

const contractDisputesRouter = Router({ mergeParams: true });

contractDisputesRouter.post(
  '/',
  requireAuth,
  requireRole('client', 'freelancer'),
  validate({ params: disputeContractIdParamSchema, body: openDisputeBodySchema }),
  disputeController.open,
);

contractDisputesRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: disputeContractIdParamSchema }),
  disputeController.listForContract,
);

const disputeRouter = Router();

disputeRouter.get(
  '/',
  requireAuth,
  requireRole('admin'),
  validate({ query: listDisputesQuerySchema }),
  disputeController.listAllAdmin,
);

disputeRouter.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: disputeIdParamSchema }),
  disputeController.getOne,
);

disputeRouter.post(
  '/:id/evidence',
  requireAuth,
  requireRole('client', 'freelancer'),
  validate({ params: disputeIdParamSchema, body: submitEvidenceBodySchema }),
  disputeController.submitEvidence,
);

disputeRouter.post(
  '/:id/resolve',
  requireAuth,
  requireRole('admin'),
  validate({ params: disputeIdParamSchema, body: resolveDisputeBodySchema }),
  disputeController.resolve,
);

export { contractDisputesRouter, disputeRouter };
