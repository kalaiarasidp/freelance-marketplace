/**
 * Payment repository — Mongoose persistence for `payments`.
 */
import { ClientSession } from 'mongoose';
import { IPayment, Payment, PaymentStatus } from './payment.model';

export interface CreatePaymentRecord {
  ledgerMode?: IPayment['ledgerMode'];
  method?: IPayment['method'];
  _id?: IPayment['_id'];
  milestoneId: string;
  contractId: string;
  clientId: string;
  freelancerId: string;
  amountPaise: number;
  status: PaymentStatus;
  provider: string;
  providerRef: string;
  failureReason?: string;
}

export const paymentRepository = {
  async create(data: CreatePaymentRecord, session: ClientSession): Promise<IPayment> {
    const payment = new Payment({
      ...data,
      ledgerMode: data.ledgerMode ?? 'SIMULATED_INTERNAL_LEDGER',
    });
    return payment.save({ session });
  },

  async findById(id: string, session?: ClientSession): Promise<IPayment | null> {
    return Payment.findById(id).session(session ?? null);
  },

  async findByContractId(contractId: string): Promise<IPayment[]> {
    return Payment.find({ contractId }).sort({ createdAt: -1 });
  },

  async findAll(paymentIds?: string[]): Promise<IPayment[]> {
    const filter = paymentIds && paymentIds.length > 0 ? { _id: { $in: paymentIds } } : {};
    return Payment.find(filter).sort({ createdAt: 1 });
  },

  async transitionStatus(
    id: string,
    expectedStatus: PaymentStatus,
    nextStatus: PaymentStatus,
    session: ClientSession,
    failureReason?: string,
  ): Promise<IPayment | null> {
    const setFields: Record<string, unknown> = { status: nextStatus };
    if (failureReason !== undefined) {
      setFields['failureReason'] = failureReason;
    }
    return Payment.findOneAndUpdate(
      { _id: id, status: expectedStatus },
      { $set: setFields },
      { new: true, session },
    );
  },
};
