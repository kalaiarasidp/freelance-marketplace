/**
 * IdempotencyKey Mongoose model — stores request payload hash and cached HTTP
 * response for payment-creating endpoints.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export interface IIdempotencyKey extends Document {
  _id: Types.ObjectId;
  compositeKey: string;
  userId: Types.ObjectId;
  key: string;
  requestHash: string;
  responseStatus: number;
  responseBody: Record<string, unknown>;
  expiresAt: Date;
  createdAt: Date;
}

const idempotencyKeySchema = new Schema<IIdempotencyKey>(
  {
    compositeKey: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    key: { type: String, required: true },
    requestHash: { type: String, required: true },
    responseStatus: { type: Number, required: true },
    responseBody: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'idempotencyKeys',
  },
);

idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const IdempotencyKey =
  (models['IdempotencyKey'] as Model<IIdempotencyKey> | undefined) ??
  model<IIdempotencyKey>('IdempotencyKey', idempotencyKeySchema);
