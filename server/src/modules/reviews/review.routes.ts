/**
 * Review controller & routes.
 */
import { Request, Response, Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { reviewService } from './review.service';
import {
  ReputationUserIdParam,
  reputationUserIdParamSchema,
  ReviewContractIdParam,
  reviewContractIdParamSchema,
  SubmitReviewInput,
  submitReviewBodySchema,
} from './review.validation';

export const reviewController = {
  submit: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as ReviewContractIdParam;
    const review = await reviewService.submitForContract(
      contractId,
      req.user!,
      req.body as SubmitReviewInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { review },
      message: 'Verified review submitted',
    };
    res.status(201).json(response);
  }),

  listForContract: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as ReviewContractIdParam;
    const reviews = await reviewService.listForContract(contractId, req.user!);
    const response: ApiResponse = { success: true, data: { reviews } };
    res.status(200).json(response);
  }),

  getReputation: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { userId } = req.params as unknown as ReputationUserIdParam;
    const result = await reviewService.getUserReputation(userId);
    const response: ApiResponse = { success: true, data: result };
    res.status(200).json(response);
  }),
};

const contractReviewsRouter = Router({ mergeParams: true });

contractReviewsRouter.post(
  '/',
  requireAuth,
  requireRole('client', 'freelancer'),
  validate({ params: reviewContractIdParamSchema, body: submitReviewBodySchema }),
  reviewController.submit,
);

contractReviewsRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: reviewContractIdParamSchema }),
  reviewController.listForContract,
);

const userReputationRouter = Router({ mergeParams: true });

userReputationRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: reputationUserIdParamSchema }),
  reviewController.getReputation,
);

export { contractReviewsRouter, userReputationRouter };
