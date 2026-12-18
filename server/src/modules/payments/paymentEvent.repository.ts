/**
 * Append-only PaymentEvent repository.
 *
 * CRITICAL INVARIANT: This repository intentionally exposes ONLY `append` and
 * read queries. No update or delete code paths exist anywhere.
 */
import { ClientSession } from 'mongoose';
import { PaymentStatus } from './payment.model';
import {
  IPaymentEvent,
  PaymentEvent,
  PaymentEventSource,
  PaymentEventType,
} from './paymentEvent.model';

export interface AppendPaymentEventInput {
  eventId: string;
  paymentId: string;
  sequence: number;
  type: PaymentEventType;
  fromStatus: PaymentStatus | null;
  toStatus: PaymentStatus;
  amountPaise: number;
  source: PaymentEventSource;
  actorId?: string;
  reason?: string;
}

export const paymentEventRepository = {
  async append(
    data: AppendPaymentEventInput,
    session: ClientSession,
  ): Promise<IPaymentEvent> {
    const ev = new PaymentEvent(data);
    return ev.save({ session });
  },

  async findByPaymentId(
    paymentId: string,
    session?: ClientSession,
  ): Promise<IPaymentEvent[]> {
    return PaymentEvent.find({ paymentId })
      .sort({ sequence: 1, createdAt: 1 })
      .session(session ?? null);
  },

  async findByPaymentIds(paymentIds: string[]): Promise<IPaymentEvent[]> {
    const filter =
      paymentIds.length > 0 ? { paymentId: { $in: paymentIds } } : {};
    return PaymentEvent.find(filter).sort({ sequence: 1, createdAt: 1 });
  },

  async countByPaymentId(paymentId: string, session?: ClientSession): Promise<number> {
    return PaymentEvent.countDocuments({ paymentId }).session(session ?? null);
  },

  async existsByEventId(eventId: string, session?: ClientSession): Promise<boolean> {
    const doc = await PaymentEvent.exists({ eventId }).session(session ?? null);
    return doc !== null;
  },
};
