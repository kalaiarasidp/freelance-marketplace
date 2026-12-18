/**
 * Dispute repository — Mongoose data access for disputes collection.
 */
import { ClientSession, Types } from 'mongoose';
import { Dispute, DisputeOutcome, DisputeStatus, IDispute, IDisputeEvidence } from './dispute.model';

export interface CreateDisputeData {
  contractId: string;
  openedBy: string;
  openedByRole: 'client' | 'freelancer';
  reason: string;
}

export const disputeRepository = {
  async create(data: CreateDisputeData, session?: ClientSession): Promise<IDispute> {
    const [doc] = await Dispute.create(
      [
        {
          contractId: new Types.ObjectId(data.contractId),
          openedBy: new Types.ObjectId(data.openedBy),
          openedByRole: data.openedByRole,
          reason: data.reason,
          status: 'open',
          evidence: [],
        },
      ],
      { session },
    );
    return doc!;
  },

  async findById(id: string, session?: ClientSession): Promise<IDispute | null> {
    return Dispute.findById(id).session(session ?? null);
  },

  async findByContractId(contractId: string): Promise<IDispute[]> {
    return Dispute.find({ contractId: new Types.ObjectId(contractId) })
      .sort({ createdAt: -1 })
      .exec();
  },

  async findAllForAdmin(status?: DisputeStatus, limit = 50): Promise<IDispute[]> {
    const filter = status ? { status } : {};
    return Dispute.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).exec();
  },

  async appendEvidence(
    disputeId: string,
    entry: Omit<IDisputeEvidence, 'submittedAt'>,
    session?: ClientSession,
  ): Promise<IDispute | null> {
    return Dispute.findOneAndUpdate(
      { _id: disputeId, status: { $in: ['open', 'under_review'] } },
      {
        $push: {
          evidence: {
            ...entry,
            submittedAt: new Date(),
          },
        },
        $set: { status: 'under_review' },
      },
      { new: true, session },
    );
  },

  async resolve(
    disputeId: string,
    data: { outcome: DisputeOutcome; resolutionNotes: string; resolvedBy: string },
    session?: ClientSession,
  ): Promise<IDispute | null> {
    return Dispute.findOneAndUpdate(
      { _id: disputeId, status: { $in: ['open', 'under_review'] } },
      {
        $set: {
          status: 'resolved',
          outcome: data.outcome,
          resolutionNotes: data.resolutionNotes,
          resolvedBy: new Types.ObjectId(data.resolvedBy),
          resolvedAt: new Date(),
        },
      },
      { new: true, session },
    );
  },
};
