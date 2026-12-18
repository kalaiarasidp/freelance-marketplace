/**
 * RefreshToken Mongoose model — stored in the `refreshTokens` collection.
 *
 * Security design:
 * - Only the SHA-256 hash (`tokenHash`) is stored, never the raw token. If the
 *   database is leaked, attackers cannot use stored hashes as cookies.
 * - `familyId` groups every rotated token originating from a single login.
 *   Replaying an already-used token revokes every token with the same `familyId`.
 */
import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IRefreshToken extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    familyId: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
    revokedAt: { type: Date, default: null },
    replacedByHash: { type: String, default: null },
  },
  {
    timestamps: true,
    collection: 'refreshTokens',
  },
);

export const RefreshToken =
  (models['RefreshToken'] as Model<IRefreshToken> | undefined) ??
  model<IRefreshToken>('RefreshToken', refreshTokenSchema);
