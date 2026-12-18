/**
 * Milestone service — enforces amount-sum invariant, contract active status,
 * milestone state machine, and client/freelancer ownership.
 */
import { ClientSession } from 'mongoose';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership, assertParticipant } from '../../utils/ownership';
import { runInTransaction } from '../../utils/runInTransaction';
import { IContract } from '../contracts/contract.model';
import { contractRepository } from '../contracts/contract.repository';
import { IMilestone, MilestoneStatus } from './milestone.model';
import { milestoneRepository } from './milestone.repository';
import {
  CreateMilestonesInput,
  RequestRevisionInput,
  SubmitDeliverableInput,
} from './milestone.validation';

export const MILESTONE_TRANSITIONS: Record<MilestoneStatus, ReadonlyArray<MilestoneStatus>> = {
  pending: ['submitted'],
  submitted: ['approved', 'revision_requested'],
  revision_requested: ['submitted'],
  approved: [],
};

function assertMilestoneTransition(from: MilestoneStatus, to: MilestoneStatus): void {
  if (!MILESTONE_TRANSITIONS[from].includes(to)) {
    throw new HttpError(409, `Cannot transition milestone from ${from} to ${to}`);
  }
}

export const milestoneService = {
  async createForContract(
    contractId: string,
    actor: JwtPayload,
    input: CreateMilestonesInput,
  ): Promise<IMilestone[]> {
    return runInTransaction(async (session) => {
      const contract = await contractRepository.findById(contractId, session);
      if (!contract) {
        throw new HttpError(404, 'Contract not found');
      }

      assertOwnership(contract.clientId, actor, {
        allowAdmin: false,
        message: 'Only the owning client can define contract milestones',
      });

      if (contract.status !== 'active') {
        throw new HttpError(409, 'Milestones can only be created for an active contract');
      }

      const existingCount = await milestoneRepository.countByContractId(contractId, session);
      if (existingCount > 0) {
        throw new HttpError(409, 'Milestones have already been created for this contract');
      }

      const totalPaise = input.milestones.reduce((sum, m) => sum + m.amountPaise, 0);
      if (totalPaise !== contract.agreedPaise) {
        throw new HttpError(
          422,
          `Milestone amounts sum (${totalPaise} paise) must equal contract agreed value (${contract.agreedPaise} paise)`,
        );
      }

      const records = input.milestones.map((m, idx) => ({
        contractId,
        order: idx + 1,
        title: m.title,
        description: m.description,
        amountPaise: m.amountPaise,
      }));

      return milestoneRepository.createMany(records, session);
    });
  },

  async listForContract(contractId: string, actor: JwtPayload): Promise<IMilestone[]> {
    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }

    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view milestones for this contract',
    });

    return milestoneRepository.findByContractId(contractId);
  },

  async getById(milestoneId: string, actor: JwtPayload): Promise<IMilestone> {
    const milestone = await milestoneRepository.findById(milestoneId);
    if (!milestone) {
      throw new HttpError(404, 'Milestone not found');
    }

    const contract = await contractRepository.findById(milestone.contractId.toString());
    if (!contract) {
      throw new HttpError(404, 'Parent contract not found');
    }

    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view this milestone',
    });

    return milestone;
  },

  async submitDeliverable(
    milestoneId: string,
    actor: JwtPayload,
    input: SubmitDeliverableInput,
  ): Promise<IMilestone> {
    const milestone = await milestoneRepository.findById(milestoneId);
    if (!milestone) {
      throw new HttpError(404, 'Milestone not found');
    }

    const contract = await contractRepository.findById(milestone.contractId.toString());
    if (!contract) {
      throw new HttpError(404, 'Parent contract not found');
    }

    assertOwnership(contract.freelancerId, actor, {
      allowAdmin: false,
      message: 'Only the assigned freelancer can submit deliverables',
    });

    if (contract.status !== 'active') {
      throw new HttpError(409, 'Cannot submit deliverable when contract is not active');
    }

    assertMilestoneTransition(milestone.status, 'submitted');

    const updated = await milestoneRepository.transitionToSubmitted(
      milestoneId,
      milestone.status,
      input.deliverableUrl,
      input.deliverableNotes,
    );
    if (!updated) {
      throw new HttpError(409, 'Milestone state changed concurrently');
    }
    return updated;
  },

  async approve(milestoneId: string, actor: JwtPayload): Promise<IMilestone> {
    const milestone = await milestoneRepository.findById(milestoneId);
    if (!milestone) {
      throw new HttpError(404, 'Milestone not found');
    }

    const contract = await contractRepository.findById(milestone.contractId.toString());
    if (!contract) {
      throw new HttpError(404, 'Parent contract not found');
    }

    assertOwnership(contract.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can approve deliverables',
    });

    if (contract.status !== 'active') {
      throw new HttpError(409, 'Cannot approve milestone when contract is not active');
    }

    assertMilestoneTransition(milestone.status, 'approved');

    const updated = await milestoneRepository.transitionToApproved(milestoneId);
    if (!updated) {
      throw new HttpError(409, 'Milestone state changed concurrently');
    }
    return updated;
  },

  async requestRevision(
    milestoneId: string,
    actor: JwtPayload,
    input: RequestRevisionInput,
  ): Promise<IMilestone> {
    const milestone = await milestoneRepository.findById(milestoneId);
    if (!milestone) {
      throw new HttpError(404, 'Milestone not found');
    }

    const contract = await contractRepository.findById(milestone.contractId.toString());
    if (!contract) {
      throw new HttpError(404, 'Parent contract not found');
    }

    assertOwnership(contract.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can request revisions',
    });

    if (contract.status !== 'active') {
      throw new HttpError(409, 'Cannot request revision when contract is not active');
    }

    assertMilestoneTransition(milestone.status, 'revision_requested');

    const updated = await milestoneRepository.transitionToRevisionRequested(
      milestoneId,
      input.reason,
    );
    if (!updated) {
      throw new HttpError(409, 'Milestone state changed concurrently');
    }
    return updated;
  },

  /** Cross-module lookup for payments module. */
  async getMilestoneWithContract(
    milestoneId: string,
    session?: ClientSession,
  ): Promise<{ milestone: IMilestone; contract: IContract }> {
    const milestone = await milestoneRepository.findById(milestoneId, session);
    if (!milestone) {
      throw new HttpError(404, 'Milestone not found');
    }
    const contract = await contractRepository.findById(
      milestone.contractId.toString(),
      session,
    );
    if (!contract) {
      throw new HttpError(404, 'Parent contract not found');
    }
    return { milestone, contract };
  },
};
