/**
 * Milestone repository — Mongoose persistence only.
 */
import { ClientSession } from 'mongoose';
import { IMilestone, Milestone, MilestoneStatus } from './milestone.model';

export interface CreateMilestoneRecord {
  contractId: string;
  order: number;
  title: string;
  description: string;
  amountPaise: number;
}

export const milestoneRepository = {
  async countByContractId(contractId: string, session?: ClientSession): Promise<number> {
    return Milestone.countDocuments({ contractId }).session(session ?? null);
  },

  async countUnapprovedByContractId(contractId: string, session?: ClientSession): Promise<number> {
    return Milestone.countDocuments({ contractId, status: { $ne: 'approved' } }).session(
      session ?? null,
    );
  },

  async createMany(
    records: CreateMilestoneRecord[],
    session: ClientSession,
  ): Promise<IMilestone[]> {
    return Milestone.insertMany(records, { session });
  },

  async findByContractId(contractId: string): Promise<IMilestone[]> {
    return Milestone.find({ contractId }).sort({ order: 1 });
  },

  async findById(id: string, session?: ClientSession): Promise<IMilestone | null> {
    return Milestone.findById(id).session(session ?? null);
  },

  async transitionToSubmitted(
    id: string,
    expectedStatus: MilestoneStatus,
    deliverableUrl: string,
    deliverableNotes?: string,
  ): Promise<IMilestone | null> {
    return Milestone.findOneAndUpdate(
      { _id: id, status: expectedStatus },
      {
        $set: {
          status: 'submitted',
          deliverableUrl,
          deliverableNotes,
          submittedAt: new Date(),
        },
      },
      { new: true },
    );
  },

  async transitionToApproved(id: string): Promise<IMilestone | null> {
    return Milestone.findOneAndUpdate(
      { _id: id, status: 'submitted' },
      { $set: { status: 'approved', approvedAt: new Date() } },
      { new: true },
    );
  },

  async transitionToRevisionRequested(
    id: string,
    reason: string,
  ): Promise<IMilestone | null> {
    return Milestone.findOneAndUpdate(
      { _id: id, status: 'submitted' },
      { $set: { status: 'revision_requested', revisionReason: reason } },
      { new: true },
    );
  },
};
