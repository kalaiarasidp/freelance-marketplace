/**
 * Proposal repository — Mongoose persistence only.
 */
import { ClientSession } from 'mongoose';
import { IProposal, Proposal, ProposalStatus } from './proposal.model';
import { EditProposalInput, SubmitProposalInput } from './proposal.validation';

export const proposalRepository = {
  async create(
    projectId: string,
    freelancerId: string,
    data: SubmitProposalInput,
  ): Promise<IProposal> {
    const proposal = new Proposal({ ...data, projectId, freelancerId });
    return proposal.save();
  },

  async findById(id: string, session?: ClientSession): Promise<IProposal | null> {
    return Proposal.findById(id).session(session ?? null);
  },

  async findByProjectAndFreelancer(
    projectId: string,
    freelancerId: string,
  ): Promise<IProposal | null> {
    return Proposal.findOne({ projectId, freelancerId });
  },

  async findByProjectId(projectId: string): Promise<IProposal[]> {
    return Proposal.find({ projectId }).sort({ createdAt: -1 });
  },

  async findByFreelancerId(freelancerId: string): Promise<IProposal[]> {
    return Proposal.find({ freelancerId }).sort({ createdAt: -1 });
  },

  async updateFields(id: string, data: EditProposalInput): Promise<IProposal | null> {
    return Proposal.findOneAndUpdate(
      { _id: id, status: 'pending' },
      { $set: data },
      { new: true, runValidators: true },
    );
  },

  async transitionStatus(
    id: string,
    expectedCurrentStatus: ProposalStatus,
    nextStatus: ProposalStatus,
    session?: ClientSession,
  ): Promise<IProposal | null> {
    return Proposal.findOneAndUpdate(
      { _id: id, status: expectedCurrentStatus },
      { $set: { status: nextStatus } },
      { new: true, session },
    );
  },

  async rejectOtherOpenProposals(
    projectId: string,
    acceptedProposalId: string,
    session: ClientSession,
  ): Promise<void> {
    await Proposal.updateMany(
      {
        projectId,
        _id: { $ne: acceptedProposalId },
        status: { $in: ['pending', 'shortlisted'] },
      },
      { $set: { status: 'rejected' } },
      { session },
    );
  },
};
