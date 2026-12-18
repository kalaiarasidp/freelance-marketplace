/**
 * Contract repository — Mongoose queries for `contracts` collection.
 */
import { ClientSession, Types } from 'mongoose';
import { Role } from '../../types';
import { Contract, ContractStatus, IContract } from './contract.model';

export interface CreateContractData {
  projectId: string;
  proposalId?: string;
  gigOrder?: IContract['gigOrder'];
  clientId: string;
  freelancerId: string;
  agreedPaise: number;
  actorId: string;
  actorRole: Role;
}

export interface TransitionContractDbInput {
  contractId: string;
  expectedFromStatus: ContractStatus;
  toStatus: ContractStatus;
  changedBy: string;
  changedByRole: Role;
  reason?: string;
  session?: ClientSession;
}

export const contractRepository = {
  async existsByProjectId(projectId: string): Promise<boolean> {
    const doc = await Contract.exists({ projectId });
    return doc !== null;
  },

  async findById(id: string, session?: ClientSession): Promise<IContract | null> {
    return Contract.findById(id).session(session ?? null);
  },

  async findByParticipant(userId: string): Promise<IContract[]> {
    const oid = new Types.ObjectId(userId);
    return Contract.find({ $or: [{ clientId: oid }, { freelancerId: oid }] })
      .sort({ createdAt: -1, _id: -1 })
      .exec();
  },

  async createActive(
    data: CreateContractData,
    session: ClientSession,
  ): Promise<IContract> {
    const now = new Date();
    const contract = new Contract({
      projectId: data.projectId,
      proposalId: data.proposalId,
      gigOrder: data.gigOrder,
      clientId: data.clientId,
      freelancerId: data.freelancerId,
      agreedPaise: data.agreedPaise,
      status: 'active',
      history: [
        {
          fromStatus: null,
          toStatus: 'active',
          changedBy: new Types.ObjectId(data.actorId),
          changedByRole: data.actorRole,
          reason: data.gigOrder ? 'Gig ordered' : 'Proposal accepted',
          changedAt: now,
        },
      ],
    });
    return contract.save({ session });
  },

  async transitionStatus(input: TransitionContractDbInput): Promise<IContract | null> {
    const now = new Date();
    const setFields: Record<string, unknown> = { status: input.toStatus };
    if (input.toStatus === 'completed') {
      setFields['completedAt'] = now;
    } else if (input.toStatus === 'cancelled') {
      setFields['cancelledAt'] = now;
    }

    return Contract.findOneAndUpdate(
      { _id: input.contractId, status: input.expectedFromStatus },
      {
        $set: setFields,
        $push: {
          history: {
            fromStatus: input.expectedFromStatus,
            toStatus: input.toStatus,
            changedBy: new Types.ObjectId(input.changedBy),
            changedByRole: input.changedByRole,
            reason: input.reason,
            changedAt: now,
          },
        },
      },
      { new: true, session: input.session },
    );
  },
};
