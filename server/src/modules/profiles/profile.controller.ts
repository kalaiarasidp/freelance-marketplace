/**
 * Profile controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { profileService } from './profile.service';
import { ProfileUserIdParam } from './profile.validation';

export const profileController = {
  upsertMe: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const profile = await profileService.upsertProfile(req.user!.sub, req.user!, req.body);
    const response: ApiResponse = {
      success: true,
      data: { profile },
      message: 'Profile saved',
    };
    res.status(200).json(response);
  }),

  updateByUserId: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { userId } = req.params as unknown as ProfileUserIdParam;
    const profile = await profileService.upsertProfile(userId, req.user!, req.body);
    const response: ApiResponse = {
      success: true,
      data: { profile },
      message: 'Profile updated',
    };
    res.status(200).json(response);
  }),

  getMe: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const profile = await profileService.getPublicProfile(req.user!.sub);
    const response: ApiResponse = { success: true, data: { profile } };
    res.status(200).json(response);
  }),

  getPublicProfile: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { userId } = req.params as unknown as ProfileUserIdParam;
    const profile = await profileService.getPublicProfile(userId);
    const response: ApiResponse = { success: true, data: { profile } };
    res.status(200).json(response);
  }),
};
