/**
 * Milestone Mongoose model — deliverable units under an active Contract.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export type MilestoneStatus =
  | 'pending'
  | 'submitted'
  | 'revision_requested'
  | 'approved';

export interface IMilestone extends Document {
  _id: Types.ObjectId;
  contractId: Types.ObjectId;
  order: number;
  title: string;
  description: string;
  /** Integer paise (never floats). */
  amountPaise: number;
  status: MilestoneStatus;
  deliverableUrl?: string;
  deliverableNotes?: string;
  revisionReason?: string;
  submittedAt?: Date;
  approvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const milestoneSchema = new Schema<IMilestone>(
  {
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true, index: true },
    order: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    amountPaise: { type: Number, required: true, min: 100 },
    status: {
      type: String,
      enum: ['pending', 'submitted', 'revision_requested', 'approved'],
      default: 'pending',
    },
    deliverableUrl: { type: String, trim: true },
    deliverableNotes: { type: String, trim: true, maxlength: 2000 },
    revisionReason: { type: String, trim: true, maxlength: 1000 },
    submittedAt: { type: Date },
    approvedAt: { type: Date },
  },
  { timestamps: true },
);

milestoneSchema.index({ contractId: 1, order: 1 }, { unique: true });

export const Milestone =
  (models['Milestone'] as Model<IMilestone> | undefined) ??
  model<IMilestone>('Milestone', milestoneSchema);
