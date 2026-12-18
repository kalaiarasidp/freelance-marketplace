import { z } from 'zod';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { Contract } from '../contracts/contract.model';
import { Milestone } from '../milestones/milestone.model';
import { User } from '../users/user.model';
import { userRepository } from '../users/user.repository';
import { DemoDeposit } from './deposit.model';
import { IPayment, Payment } from './payment.model';
import { paymentService } from './payment.service';
import type { depositBody, resolveBody } from './payment.validation';

function requireSimulation() {
  if (env.PAYMENT_MODE !== 'simulated') throw new HttpError(409, 'Demo payments are disabled');
}

export async function addFunds(userId: string, input: z.infer<typeof depositBody>) {
  requireSimulation();
  const filter = { userId, requestId: input.requestId };
  try {
    return await runInTransaction(async (session) => {
      const deposit = await new DemoDeposit({ ...filter, amountPaise: input.amountPaise }).save({ session });
      const user = await userRepository.creditWallet(userId, input.amountPaise, session);
      if (!user || !Number.isSafeInteger(user.walletPaise)) {
        throw new HttpError(409, 'Unable to update your demo balance');
      }
      return deposit;
    });
  } catch (error) {
    if (!isMongoDuplicateKeyError(error)) throw error;
    const previous = await DemoDeposit.findOne(filter);
    if (!previous || previous.amountPaise !== input.amountPaise) {
      throw new HttpError(409, 'This deposit reference has already been used');
    }
    return previous;
  }
}

export async function resolveDemoPayment(
  actor: JwtPayload, paymentId: string, outcome: z.infer<typeof resolveBody>['outcome'],
) {
  requireSimulation();
  return runInTransaction(async (session) => {
    const payment = await Payment.findOne({
      _id: paymentId, clientId: actor.sub, ledgerMode: 'SIMULATED_INTERNAL_LEDGER',
    }).session(session);
    if (!payment) throw new HttpError(404, 'Demo payment unavailable');
    if (payment.status === outcome) return payment;
    if (payment.status !== 'pending') throw new HttpError(409, 'Payment already resolved');
    if (outcome === 'succeeded') {
      const allowed = await Contract.exists({
        _id: payment.contractId, clientId: actor.sub, status: { $in: ['active', 'completed'] },
      }).session(session);
      if (!allowed) throw new HttpError(409, 'Payment is paused for this contract');
    }
    const result = await paymentService.transitionState({
      paymentId, toStatus: outcome, source: 'api', actorId: actor.sub, session,
      reason: outcome === 'succeeded' ? 'Demo payment confirmed' : 'Demo payment cancelled',
    });
    return result.payment;
  });
}

interface Overview {
  walletPaise: number;
  simulated: boolean;
  deposits: Array<{ _id: Types.ObjectId; createdAt: Date; amountPaise: number }>;
  due: Array<{
    _id: Types.ObjectId;
    contractId: Types.ObjectId;
    title: string;
    counterparty: string;
    amountPaise: number;
  }>;
  payments: Array<Pick<IPayment, '_id' | 'contractId' | 'milestoneId' | 'status' | 'amountPaise' |
    'clientId' | 'freelancerId' | 'ledgerMode' | 'provider' | 'providerRef' | 'createdAt'> &
    { title: string; counterparty: string }>;
}

export async function paymentOverview(actor: JwtPayload): Promise<Overview> {
  const client = actor.role === 'client';
  const party = client ? 'clientId' : 'freelancerId';
  const other = client ? 'freelancerId' : 'clientId';
  const filter = { [party]: actor.sub };
  const [account, contracts, payments, deposits] = await Promise.all([
    userRepository.findById(actor.sub),
    Contract.find(filter).select('status clientId freelancerId').lean(),
    Payment.find(filter).sort({ createdAt: -1, _id: -1 }).lean(),
    DemoDeposit.find({ userId: actor.sub }).select('amountPaise createdAt').sort({ createdAt: -1 }).lean(),
  ]);
  if (!account) throw new HttpError(404, 'Account unavailable');

  const [people, milestones] = await Promise.all([
    User.find({ _id: { $in: contracts.map((contract) => contract[other]) } }).select('name').lean(),
    Milestone.find({ contractId: { $in: contracts.map((contract) => contract._id) }, status: 'approved' })
      .select('contractId title amountPaise').sort({ approvedAt: -1, _id: -1 }).lean(),
  ]);
  const names = new Map(people.map((person) => [person._id.toString(), person.name]));
  const titles = new Map(milestones.map((item) => [item._id.toString(), item.title]));
  const counterparty = new Map(contracts.map((contract) => [
    contract._id.toString(), names.get(contract[other].toString()) ?? 'Marketplace member',
  ]));
  const payable = new Set(contracts.filter((item) => ['active', 'completed'].includes(item.status))
    .map((item) => item._id.toString()));
  const reserved = new Set(payments.filter((item) => ['pending', 'succeeded'].includes(item.status))
    .map((item) => item.milestoneId.toString()));

  return {
    walletPaise: account.walletPaise,
    simulated: env.PAYMENT_MODE === 'simulated',
    deposits,
    due: milestones.filter((item) => payable.has(item.contractId.toString()) && !reserved.has(item._id.toString()))
      .map((item) => ({ ...item, counterparty: counterparty.get(item.contractId.toString()) ?? 'Marketplace member' })),
    payments: payments.map((item) => ({
      ...item,
      title: titles.get(item.milestoneId.toString()) ?? 'Milestone payment',
      counterparty: counterparty.get(item.contractId.toString()) ?? 'Marketplace member',
    })),
  };
}
