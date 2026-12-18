/**
 * User service — profile lookup with resource-level ownership enforcement.
 */
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership } from '../../utils/ownership';
import { IUser } from './user.model';
import { userRepository } from './user.repository';

export const userService = {
  async getProfile(userId: string): Promise<IUser> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new HttpError(404, 'User not found');
    }
    return user;
  },

  async getUserById(targetUserId: string, actor: JwtPayload): Promise<IUser> {
    // Resource-level authorization: only the user themselves or an admin may read by ID.
    assertOwnership(targetUserId, actor, {
      allowAdmin: true,
      message: 'You may only view your own user profile',
    });

    const user = await userRepository.findById(targetUserId);
    if (!user) {
      throw new HttpError(404, 'User not found');
    }
    return user;
  },

  async listUsers(): Promise<IUser[]> {
    return userRepository.findAll();
  },
};
