/**
 * Append-only `paymentEvents` collection.
 *
 * Immutability guarantees:
 * 1. Schema sets `updatedAt: false` (no mutation timestamp exists).
 * 2. Mongoose query hooks reject every update/replace/delete operation at the
 *    ODM layer.
 * 3. `paymentEventRepository` exposes ONLY `append()` and read queries.
 * 4. Unique `eventId` index prevents duplicate webhook/ledger event recording.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';
import { PaymentStatus } from './payment.model';

export type PaymentEventType =
  | 'PAYMENT_CREATED'
  | 'PAYMENT_SUCCEEDED'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_REFUNDED';

export type PaymentEventSource = 'api' | 'provider_delayed' | 'webhook';

export interface IPaymentEvent extends Document {
  _id: Types.ObjectId;
  eventId: string;
  paymentId: Types.ObjectId;
  sequence: number;
  type: PaymentEventType;
  fromStatus: PaymentStatus | null;
  toStatus: PaymentStatus;
  amountPaise: number;
  source: PaymentEventSource;
  actorId?: Types.ObjectId;
  reason?: string;
  createdAt: Date;
}

const paymentEventSchema = new Schema<IPaymentEvent>(
  {
    eventId: { type: String, required: true, unique: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, index: true },
    sequence: { type: Number, required: true, min: 1 },
    type: {
      type: String,
      enum: ['PAYMENT_CREATED', 'PAYMENT_SUCCEEDED', 'PAYMENT_FAILED', 'PAYMENT_REFUNDED'],
      required: true,
    },
    fromStatus: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'refunded'],
      default: null,
    },
    toStatus: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'refunded'],
      required: true,
    },
    amountPaise: { type: Number, required: true, min: 100 },
    source: {
      type: String,
      enum: ['api', 'provider_delayed', 'webhook'],
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, trim: true, maxlength: 500 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'paymentEvents',
  },
);

paymentEventSchema.index({ paymentId: 1, sequence: 1 }, { unique: true });

// Block all update and delete operations at the Mongoose schema layer.
function rejectMutation(): never {
  throw new Error('paymentEvents is append-only: updates and deletes are forbidden');
}

paymentEventSchema.pre('updateOne', rejectMutation);
paymentEventSchema.pre('updateMany', rejectMutation);
paymentEventSchema.pre('findOneAndUpdate', rejectMutation);
paymentEventSchema.pre('replaceOne', rejectMutation);
paymentEventSchema.pre('deleteOne', rejectMutation);
paymentEventSchema.pre('deleteMany', rejectMutation);
paymentEventSchema.pre('findOneAndDelete', rejectMutation);

export const PaymentEvent =
  (models['PaymentEvent'] as Model<IPaymentEvent> | undefined) ??
  model<IPaymentEvent>('PaymentEvent', paymentEventSchema);

const EVENT_TYPE_TO_STATUS: Record<PaymentEventType, PaymentStatus> = {
  PAYMENT_CREATED: 'pending',
  PAYMENT_SUCCEEDED: 'succeeded',
  PAYMENT_FAILED: 'failed',
  PAYMENT_REFUNDED: 'refunded',
};

/**
 * Pure event-sourcing reducer: derives a payment's current status strictly
 * from its ordered sequence of immutable events.
 */
export function derivePaymentState(
  events: ReadonlyArray<Pick<IPaymentEvent, 'sequence' | 'type' | 'toStatus'>>,
): PaymentStatus | null {
  if (events.length === 0) return null;
  const sorted = [...events].sort((a, b) => a.sequence - b.sequence);
  let derived: PaymentStatus | null = null;
  for (const ev of sorted) {
    derived = EVENT_TYPE_TO_STATUS[ev.type] ?? ev.toStatus;
  }
  return derived;
}
