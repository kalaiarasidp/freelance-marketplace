/**
 * Milestone controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { milestoneService } from './milestone.service';
import {
  CreateMilestonesInput,
  MilestoneContractIdParam,
  MilestoneIdParam,
  RequestRevisionInput,
  SubmitDeliverableInput,
} from './milestone.validation';

export const milestoneController = {
  createForContract: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as MilestoneContractIdParam;
    const milestones = await milestoneService.createForContract(
      contractId,
      req.user!,
      req.body as CreateMilestonesInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { milestones },
      message: 'Milestones created',
    };
    res.status(201).json(response);
  }),

  listForContract: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as MilestoneContractIdParam;
    const milestones = await milestoneService.listForContract(contractId, req.user!);
    const response: ApiResponse = { success: true, data: { milestones } };
    res.status(200).json(response);
  }),

  getOne: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as MilestoneIdParam;
    const milestone = await milestoneService.getById(id, req.user!);
    const response: ApiResponse = { success: true, data: { milestone } };
    res.status(200).json(response);
  }),

  submitDeliverable: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as MilestoneIdParam;
    const milestone = await milestoneService.submitDeliverable(
      id,
      req.user!,
      req.body as SubmitDeliverableInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { milestone },
      message: 'Deliverable submitted',
    };
    res.status(200).json(response);
  }),

  approve: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as MilestoneIdParam;
    const milestone = await milestoneService.approve(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { milestone },
      message: 'Milestone approved',
    };
    res.status(200).json(response);
  }),

  requestRevision: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as MilestoneIdParam;
    const milestone = await milestoneService.requestRevision(
      id,
      req.user!,
      req.body as RequestRevisionInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { milestone },
      message: 'Revision requested',
    };
    res.status(200).json(response);
  }),
};
