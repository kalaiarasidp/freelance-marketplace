/**
 * Review Mongoose model — verified reviews linked to completed contracts.
 * Compound unique index { contractId: 1, reviewerId: 1 } guarantees at most
 * one review per party per contract.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export interface IReview extends Document {
  _id: Types.ObjectId;
  contractId: Types.ObjectId;
  projectId: Types.ObjectId;
  reviewerId: Types.ObjectId;
  revieweeId: Types.ObjectId;
  rating: number;
  comment: string;
  onTimeDelivery: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
  {
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    reviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    revieweeId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 1000 },
    onTimeDelivery: { type: Boolean, default: true },
  },
  { timestamps: true },
);

reviewSchema.index({ contractId: 1, reviewerId: 1 }, { unique: true });

export const Review =
  (models['Review'] as Model<IReview> | undefined) ?? model<IReview>('Review', reviewSchema);
