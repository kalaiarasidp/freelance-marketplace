/**
 * Message controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { messageService } from './message.service';
import {
  ListMessagesQuery,
  MessageContractIdParam,
  MessageReadParam,
} from './message.validation';

export const messageController = {
  getHistory: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as MessageContractIdParam;
    const result = await messageService.getHistory(
      contractId,
      req.user!,
      req.query as unknown as ListMessagesQuery,
    );
    res.status(200).json({
      success: true,
      data: result.messages,
      pagination: result.pagination,
    });
  }),

  markRead: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId, messageId } = req.params as unknown as MessageReadParam;
    const message = await messageService.markAsRead(contractId, messageId, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { message },
      message: 'Read receipt recorded',
    };
    res.status(200).json(response);
  }),
};
