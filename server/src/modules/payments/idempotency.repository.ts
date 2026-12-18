/**
 * IdempotencyKey repository.
 */
import { ClientSession } from 'mongoose';
import { IIdempotencyKey, IdempotencyKey } from './idempotencyKey.model';

export interface SaveIdempotencyData {
  compositeKey: string;
  userId: string;
  key: string;
  requestHash: string;
  responseStatus: number;
  responseBody: Record<string, unknown>;
  expiresAt: Date;
}

export const idempotencyRepository = {
  async findByCompositeKey(
    compositeKey: string,
    session?: ClientSession,
  ): Promise<IIdempotencyKey | null> {
    return IdempotencyKey.findOne({ compositeKey }).session(session ?? null);
  },

  async saveResult(
    data: SaveIdempotencyData,
    session: ClientSession,
  ): Promise<IIdempotencyKey> {
    const doc = new IdempotencyKey(data);
    return doc.save({ session });
  },
};
