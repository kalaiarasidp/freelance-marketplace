/**
 * BackgroundJob Mongoose model stored in the `jobs` collection.
 * No external queue libraries (Redis/BullMQ/Kafka) are used.
 *
 * Indexes:
 * - { status: 1, runAt: 1 }: fast claim of pending due jobs.
 * - { status: 1, lockedUntil: 1 }: fast recovery of expired worker locks.
 * - { idempotencyKey: 1 } unique partial: optional enqueue deduplication.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface IBackgroundJob extends Document {
  _id: Types.ObjectId;
  type: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: Date;
  lockedUntil: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const backgroundJobSchema = new Schema<IBackgroundJob>(
  {
    type: { type: String, required: true, trim: true },
    payload: { type: Schema.Types.Mixed, required: true, default: {} },
    idempotencyKey: { type: String, trim: true },
    status: {
      type: String,
      enum: ['pending', 'running', 'completed', 'failed'],
      default: 'pending',
    },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 3, min: 1 },
    runAt: { type: Date, required: true, default: Date.now },
    lockedUntil: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  {
    timestamps: true,
    collection: 'jobs',
  },
);

backgroundJobSchema.index({ status: 1, runAt: 1 });
backgroundJobSchema.index({ status: 1, lockedUntil: 1 });
backgroundJobSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);

export const BackgroundJob =
  (models['BackgroundJob'] as Model<IBackgroundJob> | undefined) ??
  model<IBackgroundJob>('BackgroundJob', backgroundJobSchema);
