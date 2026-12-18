/**
 * Auth repository — all Mongoose operations on the `refreshTokens` collection.
 *
 * Supports passing an optional `ClientSession` so token rotation runs atomically
 * inside a MongoDB multi-document transaction.
 */
import { ClientSession, Types } from 'mongoose';
import { RefreshToken, IRefreshToken } from './refreshToken.model';

export interface CreateRefreshTokenData {
  userId: Types.ObjectId | string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}

export const authRepository = {
  async createRefreshToken(
    data: CreateRefreshTokenData,
    session?: ClientSession,
  ): Promise<IRefreshToken> {
    const doc = new RefreshToken(data);
    return doc.save({ session });
  },

  async findByTokenHash(
    tokenHash: string,
    session?: ClientSession,
  ): Promise<IRefreshToken | null> {
    return RefreshToken.findOne({ tokenHash }).session(session ?? null);
  },

  /**
   * Atomically marks an active token as replaced.
   * Guarding on `{ revokedAt: null, replacedByHash: null }` prevents two
   * concurrent refresh requests from both rotating the same token.
   */
  async markTokenReplaced(
    id: string,
    replacedByHash: string,
    revokedAt: Date,
    session: ClientSession,
  ): Promise<IRefreshToken | null> {
    return RefreshToken.findOneAndUpdate(
      { _id: id, revokedAt: null, replacedByHash: null },
      { $set: { revokedAt, replacedByHash } },
      { new: true, session },
    );
  },

  async revokeFamily(familyId: string, revokedAt: Date = new Date()): Promise<void> {
    await RefreshToken.updateMany(
      { familyId, revokedAt: null },
      { $set: { revokedAt } },
    );
  },

  async revokeAllForUser(userId: string, revokedAt: Date = new Date()): Promise<void> {
    await RefreshToken.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt } },
    );
  },
};
