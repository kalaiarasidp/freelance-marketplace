/**
 * Proposal controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { proposalService } from './proposal.service';
import {
  EditProposalInput,
  ProposalIdParam,
  ProposalProjectIdParam,
  SubmitProposalInput,
} from './proposal.validation';

export const proposalController = {
  submit: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { projectId } = req.params as unknown as ProposalProjectIdParam;
    const proposal = await proposalService.submit(
      projectId,
      req.user!,
      req.body as SubmitProposalInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { proposal },
      message: 'Proposal submitted',
    };
    res.status(201).json(response);
  }),

  listForProject: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { projectId } = req.params as unknown as ProposalProjectIdParam;
    const proposals = await proposalService.listForProject(projectId, req.user!);
    const response: ApiResponse = { success: true, data: { proposals } };
    res.status(200).json(response);
  }),

  listMine: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const proposals = await proposalService.listMine(req.user!);
    const response: ApiResponse = { success: true, data: { proposals } };
    res.status(200).json(response);
  }),

  getOne: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProposalIdParam;
    const proposal = await proposalService.getById(id, req.user!);
    const response: ApiResponse = { success: true, data: { proposal } };
    res.status(200).json(response);
  }),

  edit: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProposalIdParam;
    const proposal = await proposalService.edit(id, req.user!, req.body as EditProposalInput);
    const response: ApiResponse = {
      success: true,
      data: { proposal },
      message: 'Proposal updated',
    };
    res.status(200).json(response);
  }),

  withdraw: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProposalIdParam;
    const proposal = await proposalService.withdraw(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { proposal },
      message: 'Proposal withdrawn',
    };
    res.status(200).json(response);
  }),

  shortlist: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProposalIdParam;
    const proposal = await proposalService.shortlist(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { proposal },
      message: 'Proposal shortlisted',
    };
    res.status(200).json(response);
  }),

  reject: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProposalIdParam;
    const proposal = await proposalService.reject(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { proposal },
      message: 'Proposal rejected',
    };
    res.status(200).json(response);
  }),

  accept: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProposalIdParam;
    const { proposal, contract } = await proposalService.accept(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { proposal, contract },
      message: 'Proposal accepted',
    };
    res.status(200).json(response);
  }),
};
