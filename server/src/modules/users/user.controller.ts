/**
 * User controller — HTTP only: extract params/actor → call service → respond.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { userService } from './user.service';
import { UserIdParam } from './user.validation';

export const userController = {
  getProfile: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const user = await userService.getProfile(req.user!.sub);
    const response: ApiResponse = { success: true, data: { user } };
    res.status(200).json(response);
  }),

  getUserById: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as UserIdParam;
    const user = await userService.getUserById(id, req.user!);
    const response: ApiResponse = { success: true, data: { user } };
    res.status(200).json(response);
  }),

  listUsers: asyncHandler(async (_req: Request, res: Response): Promise<void> => {
    const users = await userService.listUsers();
    const response: ApiResponse = { success: true, data: { users } };
    res.status(200).json(response);
  }),
};
