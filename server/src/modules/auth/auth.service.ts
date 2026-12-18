/**
 * Auth service — registration, login, 15m JWT access tokens, rotating refresh
 * tokens, token-family reuse detection, logout, and logout-all.
 */
import { createHash, randomBytes, randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { isMongoDuplicateKeyError } from '../../utils/runInTransaction';
import { IUser } from '../users/user.model';
import { userRepository } from '../users/user.repository';
import { authRepository } from './auth.repository';
import { LoginBodyInput, RegisterBodyInput } from './auth.validation';

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: IUser;
}

class ConcurrentReuseError extends Error {
  constructor() {
    super('Concurrent refresh token reuse detected');
  }
}

function generateRawRefreshToken(): string {
  return randomBytes(48).toString('hex');
}

function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function getRefreshExpiryDate(): Date {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + env.JWT_REFRESH_EXPIRES_DAYS);
  return expiresAt;
}

function signAccessToken(user: IUser): string {
  const payload: JwtPayload = {
    sub: user._id.toString(),
    role: user.role,
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

async function issueSessionTokens(user: IUser): Promise<AuthResult> {
  const accessToken = signAccessToken(user);
  const refreshToken = generateRawRefreshToken();
  const familyId = randomUUID();

  await authRepository.createRefreshToken({
    userId: user._id,
    tokenHash: hashRefreshToken(refreshToken),
    familyId,
    expiresAt: getRefreshExpiryDate(),
  });

  return { accessToken, refreshToken, user };
}

export const authService = {
  async register(input: RegisterBodyInput): Promise<AuthResult> {
    const exists = await userRepository.existsByEmail(input.email);
    if (exists) {
      throw new HttpError(409, 'Email already registered');
    }

    try {
      const user = await userRepository.create(input);
      return issueSessionTokens(user);
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        throw new HttpError(409, 'Email already registered');
      }
      throw err;
    }
  },

  async login(input: LoginBodyInput): Promise<AuthResult> {
    const user = await userRepository.findByEmail(input.email);

    // Identical error for missing email and wrong password prevents user enumeration.
    if (!user || !(await user.comparePassword(input.password))) {
      throw new HttpError(401, 'Invalid credentials');
    }

    return issueSessionTokens(user);
  },

  async refresh(rawRefreshToken: string | undefined): Promise<AuthResult> {
    if (!rawRefreshToken) {
      throw new HttpError(401, 'Refresh token missing');
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const existing = await authRepository.findByTokenHash(tokenHash);

    if (!existing) {
      throw new HttpError(401, 'Invalid refresh token');
    }

    // Reuse detection: an already-revoked or already-replaced token was replayed.
    // Revoke the entire family OUTSIDE any aborted transaction so it always persists.
    if (existing.revokedAt !== null || existing.replacedByHash !== null) {
      await authRepository.revokeFamily(existing.familyId);
      logger.warn(
        { userId: existing.userId.toString(), familyId: existing.familyId },
        'refresh token reuse detected; family revoked',
      );
      throw new HttpError(401, 'Refresh token reuse detected');
    }

    if (existing.expiresAt <= new Date()) {
      await authRepository.revokeFamily(existing.familyId);
      throw new HttpError(401, 'Refresh token expired');
    }

    const user = await userRepository.findById(existing.userId.toString());
    if (!user) {
      await authRepository.revokeFamily(existing.familyId);
      throw new HttpError(401, 'User not found');
    }

    const newRawToken = generateRawRefreshToken();
    const newTokenHash = hashRefreshToken(newRawToken);
    const now = new Date();

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const updated = await authRepository.markTokenReplaced(
          existing._id.toString(),
          newTokenHash,
          now,
          session,
        );
        if (!updated) {
          throw new ConcurrentReuseError();
        }

        await authRepository.createRefreshToken(
          {
            userId: existing.userId,
            tokenHash: newTokenHash,
            familyId: existing.familyId,
            expiresAt: getRefreshExpiryDate(),
          },
          session,
        );
      });
    } catch (err) {
      if (err instanceof ConcurrentReuseError) {
        await authRepository.revokeFamily(existing.familyId);
        logger.warn(
          { userId: existing.userId.toString(), familyId: existing.familyId },
          'concurrent refresh token reuse detected; family revoked',
        );
        throw new HttpError(401, 'Refresh token reuse detected');
      }
      throw err;
    } finally {
      await session.endSession();
    }

    return {
      accessToken: signAccessToken(user),
      refreshToken: newRawToken,
      user,
    };
  },

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }
    const existing = await authRepository.findByTokenHash(hashRefreshToken(rawRefreshToken));
    if (existing) {
      await authRepository.revokeFamily(existing.familyId);
    }
  },

  async logoutAll(userId: string): Promise<void> {
    await authRepository.revokeAllForUser(userId);
  },
};
