/**
 * Payment record tied to an approved milestone.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';

export interface IPayment extends Document {
  _id: Types.ObjectId;
  milestoneId: Types.ObjectId;
  contractId: Types.ObjectId;
  clientId: Types.ObjectId;
  freelancerId: Types.ObjectId;
  /** Integer paise (never floats). */
  amountPaise: number;
  status: PaymentStatus;
  ledgerMode: 'SIMULATED_INTERNAL_LEDGER' | 'RAZORPAY';
  gatewayPaymentId?: string;
  method?: 'card' | 'upi' | 'wallet';
  provider: string;
  providerRef: string;
  failureReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    milestoneId: { type: Schema.Types.ObjectId, ref: 'Milestone', required: true },
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true, index: true },
    clientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    freelancerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amountPaise: { type: Number, required: true, min: 100 },
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'refunded'],
      default: 'pending',
    },
    ledgerMode: {
      type: String,
      enum: ['SIMULATED_INTERNAL_LEDGER', 'RAZORPAY'],
      default: 'SIMULATED_INTERNAL_LEDGER',
      required: true,
    },
    provider: { type: String, required: true },
    gatewayPaymentId: { type: String, unique: true, sparse: true },
    method: { type: String, enum: ['card', 'upi', 'wallet'], immutable: true },
    providerRef: { type: String, required: true, index: true },
    failureReason: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

// Prevent paying the same milestone twice (failed payments may be retried).
paymentSchema.index(
  { milestoneId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['pending', 'succeeded'] } },
    name: 'unique_active_payment_per_milestone',
  },
);

// Protect payment history: disallow deletions, mutations on refunded records,
// and silent edits to immutable ledger fields (amountPaise, parties, ledgerMode).
paymentSchema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('Payment history is immutable and cannot be deleted');
});

paymentSchema.pre(
  ['updateOne', 'findOneAndUpdate', 'replaceOne', 'updateMany'],
  async function () {
    const update = this.getUpdate() as Record<string, Record<string, unknown>> | null;
    if (update) {
      const setObj = update['$set'] ?? update;
      const immutableFields = [
        'amountPaise',
        'milestoneId',
        'contractId',
        'clientId',
        'freelancerId',
        'ledgerMode',
        'provider',
      ];
      for (const field of immutableFields) {
        if (field in setObj) {
          throw new Error(`Payment field '${field}' is immutable and cannot be modified`);
        }
      }
    }

    const existing = await this.model
      .findOne(this.getFilter())
      .select('status')
      .session(this.getOptions().session ?? null)
      .lean<{ status?: PaymentStatus } | null>();

    if (existing?.status === 'refunded') {
      throw new Error('Refunded payments are terminal and cannot be modified');
    }
  },
);

export const Payment =
  (models['Payment'] as Model<IPayment> | undefined) ??
  model<IPayment>('Payment', paymentSchema);
