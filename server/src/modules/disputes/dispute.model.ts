/**
 * Dispute Mongoose model — tracks contract disputes, text-first evidence entries,
 * and admin resolution outcomes. Enforces one unresolved dispute per contract.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export type DisputeStatus = 'open' | 'under_review' | 'resolved';

export type DisputeOutcome =
  | 'release_to_freelancer'
  | 'refund_to_client'
  | 'resume_contract'
  | 'cancel_contract';

export interface IDisputeEvidence {
  submittedBy: Types.ObjectId;
  submittedByRole: 'client' | 'freelancer' | 'admin';
  text: string;
  uploadId?: Types.ObjectId;
  submittedAt: Date;
}

export interface IDispute extends Document {
  _id: Types.ObjectId;
  contractId: Types.ObjectId;
  openedBy: Types.ObjectId;
  openedByRole: 'client' | 'freelancer';
  reason: string;
  status: DisputeStatus;
  evidence: IDisputeEvidence[];
  outcome?: DisputeOutcome;
  resolutionNotes?: string;
  resolvedBy?: Types.ObjectId;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const evidenceSchema = new Schema<IDisputeEvidence>(
  {
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedByRole: { type: String, enum: ['client', 'freelancer', 'admin'], required: true },
    text: { type: String, required: true, trim: true, maxlength: 5000 },
    uploadId: { type: Schema.Types.ObjectId, ref: 'Upload', required: false },
    submittedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const disputeSchema = new Schema<IDispute>(
  {
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true, index: true },
    openedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    openedByRole: { type: String, enum: ['client', 'freelancer'], required: true },
    reason: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ['open', 'under_review', 'resolved'],
      required: true,
      default: 'open',
    },
    evidence: { type: [evidenceSchema], default: [] },
    outcome: {
      type: String,
      enum: ['release_to_freelancer', 'refund_to_client', 'resume_contract', 'cancel_contract'],
    },
    resolutionNotes: { type: String, trim: true, maxlength: 2000 },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
  },
  {
    collection: 'disputes',
    timestamps: true,
  },
);

disputeSchema.index(
  { contractId: 1 },
  {
    unique: true,
    name: 'unique_open_dispute_per_contract',
    partialFilterExpression: { status: { $in: ['open', 'under_review'] } },
  },
);

export const Dispute =
  (models['Dispute'] as Model<IDispute> | undefined) ?? model<IDispute>('Dispute', disputeSchema);
