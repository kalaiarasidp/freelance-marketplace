/**
 * Contract Mongoose model — represents an agreement created when a proposal is
 * accepted, including an immutable audit trail (`history`) of state changes.
 *
 * Database-level invariant:
 * - { projectId: 1 } unique partial index where status in ['active', 'disputed', 'completed']:
 *   guarantees at most ONE active/in-flight/completed contract per project.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';
import { Role } from '../../types';

export type ContractStatus = 'active' | 'completed' | 'disputed' | 'cancelled';

export interface IContractHistoryEntry {
  fromStatus: ContractStatus | null;
  toStatus: ContractStatus;
  changedBy: Types.ObjectId;
  changedByRole: Role;
  reason?: string;
  changedAt: Date;
}

export interface IContract extends Document {
  _id: Types.ObjectId;
  projectId: Types.ObjectId;
  proposalId?: Types.ObjectId;
  gigOrder?: {
    gigId: Types.ObjectId;
    revision: number;
    requestId: string;
    title: string;
    brief: string;
    dueAt: Date;
  };
  clientId: Types.ObjectId;
  freelancerId: Types.ObjectId;
  agreedPaise: number;
  status: ContractStatus;
  history: IContractHistoryEntry[];
  completedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const contractHistorySchema = new Schema<IContractHistoryEntry>(
  {
    fromStatus: {
      type: String,
      enum: ['active', 'completed', 'disputed', 'cancelled'],
      default: null,
    },
    toStatus: {
      type: String,
      enum: ['active', 'completed', 'disputed', 'cancelled'],
      required: true,
    },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedByRole: { type: String, enum: ['client', 'freelancer', 'admin'], required: true },
    reason: { type: String, trim: true, maxlength: 500 },
    changedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const contractSchema = new Schema<IContract>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    proposalId: { type: Schema.Types.ObjectId, ref: 'Proposal' },
    gigOrder: {
      type: new Schema({
        gigId: { type: Schema.Types.ObjectId, ref: 'Gig', required: true },
        revision: { type: Number, required: true },
        requestId: { type: String, required: true },
        title: { type: String, required: true },
        brief: { type: String, required: true },
        dueAt: { type: Date, required: true },
      }, { _id: false }),
      immutable: true,
    },
    clientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    freelancerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    agreedPaise: { type: Number, required: true, min: 100 },
    status: {
      type: String,
      enum: ['active', 'completed', 'disputed', 'cancelled'],
      default: 'active',
    },
    history: { type: [contractHistorySchema], default: [] },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

contractSchema.index(
  { projectId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['active', 'disputed', 'completed'] } },
    name: 'unique_active_contract_per_project',
  },
);

contractSchema.index(
  { clientId: 1, 'gigOrder.requestId': 1 },
  { unique: true, partialFilterExpression: { 'gigOrder.requestId': { $exists: true } } },
);

// Immutability guards: completed contracts and contract history cannot be silently modified.
contractSchema.pre(
  ['updateOne', 'findOneAndUpdate', 'replaceOne', 'updateMany'],
  async function () {
    const update = this.getUpdate() as Record<string, Record<string, unknown>> | null;
    if (update) {
      const setObj = update['$set'];
      const unsetObj = update['$unset'];
      if (
        (setObj && 'history' in setObj) ||
        (unsetObj && 'history' in unsetObj) ||
        '$pull' in update ||
        '$pop' in update
      ) {
        throw new Error('Contract history is append-only and cannot be overwritten');
      }
    }

    const existing = await this.model
      .findOne(this.getFilter())
      .select('status')
      .session(this.getOptions().session ?? null)
      .lean<{ status?: ContractStatus } | null>();

    if (existing?.status === 'completed') {
      throw new Error('Completed contracts are immutable and cannot be modified');
    }
  },
);

contractSchema.pre(['deleteOne', 'findOneAndDelete', 'deleteMany'], async function () {
  const existing = await this.model
    .findOne(this.getFilter())
    .select('status')
    .session(this.getOptions().session ?? null)
    .lean<{ status?: ContractStatus } | null>();

  if (existing?.status === 'completed') {
    throw new Error('Completed contracts cannot be deleted');
  }
});

export const Contract =
  (models['Contract'] as Model<IContract> | undefined) ??
  model<IContract>('Contract', contractSchema);
