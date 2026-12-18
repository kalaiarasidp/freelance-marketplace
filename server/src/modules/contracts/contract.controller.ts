/**
 * Contract controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { contractService } from './contract.service';
import { ContractIdParam, ContractTransitionBody } from './contract.validation';

export const contractController = {
  listMine: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const contracts = await contractService.listMine(req.user!.sub);
    const response: ApiResponse = { success: true, data: { contracts } };
    res.status(200).json(response);
  }),

  getOne: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ContractIdParam;
    const contract = await contractService.getById(id, req.user!);
    const response: ApiResponse = { success: true, data: { contract } };
    res.status(200).json(response);
  }),

  complete: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ContractIdParam;
    const { reason } = req.body as ContractTransitionBody;
    const contract = await contractService.transitionStatus({
      contractId: id,
      toStatus: 'completed',
      actor: req.user!,
      reason,
    });
    const response: ApiResponse = {
      success: true,
      data: { contract },
      message: 'Contract completed',
    };
    res.status(200).json(response);
  }),

  cancel: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ContractIdParam;
    const { reason } = req.body as ContractTransitionBody;
    const contract = await contractService.transitionStatus({
      contractId: id,
      toStatus: 'cancelled',
      actor: req.user!,
      reason,
    });
    const response: ApiResponse = {
      success: true,
      data: { contract },
      message: 'Contract cancelled',
    };
    res.status(200).json(response);
  }),
};
