/**
 * Contract service — single authoritative state-machine transition function
 * with authorization checks, immutable transition history, and transactional
 * project completion sync.
 */
import { ClientSession } from 'mongoose';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership, assertParticipant } from '../../utils/ownership';
import { runInTransaction } from '../../utils/runInTransaction';
import { auditService } from '../audit/audit.service';
import { milestoneRepository } from '../milestones/milestone.repository';
import { projectRepository } from '../projects/project.repository';
import { projectListCache } from '../projects/projectListCache';
import { ContractStatus, IContract } from './contract.model';
import { contractRepository, CreateContractData } from './contract.repository';

export const CONTRACT_TRANSITIONS: Record<ContractStatus, ReadonlyArray<ContractStatus>> = {
  active: ['completed', 'disputed', 'cancelled'],
  disputed: ['active', 'cancelled'],
  completed: [],
  cancelled: [],
};

export interface TransitionContractParams {
  contractId: string;
  toStatus: ContractStatus;
  actor: JwtPayload;
  reason?: string;
  session?: ClientSession;
}

function assertTransitionAuthorization(
  contract: IContract,
  toStatus: ContractStatus,
  actor: JwtPayload,
): void {
  if (toStatus === 'completed') {
    if (actor.role !== 'client') {
      throw new HttpError(403, 'Only a client can complete a contract');
    }
    assertOwnership(contract.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can complete this contract',
    });
    return;
  }

  if (toStatus === 'cancelled' || toStatus === 'active') {
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Only an admin can perform this contract transition');
    }
    return;
  }

  if (toStatus === 'disputed') {
    if (actor.role !== 'client' && actor.role !== 'freelancer') {
      throw new HttpError(403, 'Only contract parties can dispute a contract');
    }
    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: false,
      message: 'Only parties to this contract can raise a dispute',
    });
  }
}

export const contractService = {
  async existsForProject(projectId: string): Promise<boolean> {
    return contractRepository.existsByProjectId(projectId);
  },

  async createFromAcceptedProposal(
    data: CreateContractData,
    session: ClientSession,
  ): Promise<IContract> {
    return contractRepository.createActive(data, session);
  },

  async getById(contractId: string, actor: JwtPayload): Promise<IContract> {
    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }
    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view this contract',
    });
    return contract;
  },

  async listMine(userId: string): Promise<IContract[]> {
    return contractRepository.findByParticipant(userId);
  },

  /**
   * Single state-machine transition function for all contract status changes.
   * Checks authorization, validates the transition table, records the change
   * in `contract.history`, and syncs project status when completed.
   */
  async transitionStatus(params: TransitionContractParams): Promise<IContract> {
    const { contractId, toStatus, actor, reason, session: existingSession } = params;

    const execute = async (session: ClientSession): Promise<IContract> => {
      const contract = await contractRepository.findById(contractId, session);
      if (!contract) {
        throw new HttpError(404, 'Contract not found');
      }

      assertTransitionAuthorization(contract, toStatus, actor);

      if (!CONTRACT_TRANSITIONS[contract.status].includes(toStatus)) {
        throw new HttpError(
          409,
          `Cannot transition contract from ${contract.status} to ${toStatus}`,
        );
      }

      if (toStatus === 'completed') {
        const totalMilestones = await milestoneRepository.countByContractId(contractId, session);
        if (totalMilestones > 0) {
          const unapproved = await milestoneRepository.countUnapprovedByContractId(
            contractId,
            session,
          );
          if (unapproved > 0) {
            throw new HttpError(
              409,
              'All contract milestones must be approved before completing the contract',
            );
          }
        }
      }

      const updated = await contractRepository.transitionStatus({
        contractId,
        expectedFromStatus: contract.status,
        toStatus,
        changedBy: actor.sub,
        changedByRole: actor.role,
        reason,
        session,
      });

      if (!updated) {
        throw new HttpError(409, 'Contract state changed concurrently');
      }

      if (toStatus === 'completed') {
        await projectRepository.transitionStatus(
          contract.projectId.toString(),
          'in_progress',
          'completed',
          session,
        );
      } else if (toStatus === 'cancelled') {
        await projectRepository.transitionStatus(
          contract.projectId.toString(),
          'in_progress',
          'closed',
          session,
        );
      }

      await auditService.record(
        {
          actorId: actor.sub,
          actorRole: actor.role,
          action: `CONTRACT_${toStatus.toUpperCase()}`,
          entityType: 'contract',
          entityId: contractId,
          before: { status: contract.status },
          after: { status: updated.status, reason: reason ?? null },
        },
        session,
      );

      return updated;
    };

    const updatedContract = existingSession
      ? await execute(existingSession)
      : await runInTransaction(execute);

    if (!existingSession && (toStatus === 'completed' || toStatus === 'cancelled')) {
      projectListCache.invalidate();
    }

    return updatedContract;
  },
};
