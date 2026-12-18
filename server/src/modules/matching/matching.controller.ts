/**
 * Matching controller — HTTP only.
 */
import { Request, Response } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { matchingService } from './matching.service';
import {
  MatchingProjectIdParam,
  RecommendedFreelancersQuery,
} from './matching.validation';

export const matchingController = {
  getRecommendedFreelancers: asyncHandler(
    async (req: Request, res: Response): Promise<void> => {
      const { projectId } = req.params as unknown as MatchingProjectIdParam;
      const result = await matchingService.getRecommendedFreelancers(
        projectId,
        req.user!,
        req.query as unknown as RecommendedFreelancersQuery,
      );

      res.status(200).json({
        success: true,
        data: result.items,
        pagination: result.pagination,
      });
    },
  ),
};
