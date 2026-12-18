/**
 * Proposal Mongoose model.
 *
 * Database-level invariants:
 * 1. { projectId: 1, freelancerId: 1 } unique: at most one proposal per freelancer per project.
 * 2. { projectId: 1 } unique partial index where status === 'accepted':
 *    guarantees at most ONE accepted proposal per project even under concurrent
 *    transactions or bypassing service-layer checks.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export type ProposalStatus =
  | 'pending'
  | 'shortlisted'
  | 'accepted'
  | 'rejected'
  | 'withdrawn';

export interface IProposal extends Document {
  _id: Types.ObjectId;
  projectId: Types.ObjectId;
  freelancerId: Types.ObjectId;
  coverLetter: string;
  bidPaise: number;
  estimatedDays: number;
  status: ProposalStatus;
  createdAt: Date;
  updatedAt: Date;
}

const proposalSchema = new Schema<IProposal>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    freelancerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    coverLetter: { type: String, required: true, trim: true, maxlength: 2000 },
    bidPaise: { type: Number, required: true, min: 100 },
    estimatedDays: { type: Number, required: true, min: 1, max: 365 },
    status: {
      type: String,
      enum: ['pending', 'shortlisted', 'accepted', 'rejected', 'withdrawn'],
      default: 'pending',
    },
  },
  { timestamps: true },
);

proposalSchema.index({ projectId: 1, freelancerId: 1 }, { unique: true });
proposalSchema.index({ projectId: 1, status: 1, createdAt: -1 });
proposalSchema.index(
  { projectId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'accepted' },
    name: 'unique_accepted_proposal_per_project',
  },
);

export const Proposal =
  (models['Proposal'] as Model<IProposal> | undefined) ??
  model<IProposal>('Proposal', proposalSchema);
