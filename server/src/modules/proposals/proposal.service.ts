/**
 * Proposal service — enforces role checks, ownership rules, project status
 * checks, explicit state machine transitions, and atomic proposal acceptance
 * in one MongoDB transaction with bounded transient-error retries.
 */
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership, assertParticipant } from '../../utils/ownership';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { IContract } from '../contracts/contract.model';
import { contractService } from '../contracts/contract.service';
import { JOB_TYPES } from '../jobs/job.handlers';
import { jobRepository } from '../jobs/job.repository';
import { projectService } from '../projects/project.service';
import { IProposal, ProposalStatus } from './proposal.model';
import { proposalRepository } from './proposal.repository';
import { EditProposalInput, SubmitProposalInput } from './proposal.validation';

const ALLOWED_TRANSITIONS: Record<ProposalStatus, ReadonlyArray<ProposalStatus>> = {
  pending: ['shortlisted', 'accepted', 'rejected', 'withdrawn'],
  shortlisted: ['accepted', 'rejected', 'withdrawn'],
  accepted: [],
  rejected: [],
  withdrawn: [],
};

function assertTransition(from: ProposalStatus, to: ProposalStatus): void {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new HttpError(409, `Cannot transition proposal from ${from} to ${to}`);
  }
}

export const proposalService = {
  async submit(
    projectId: string,
    actor: JwtPayload,
    input: SubmitProposalInput,
  ): Promise<IProposal> {
    const project = await projectService.getById(projectId);

    if (project.clientId.toString() === actor.sub) {
      throw new HttpError(403, 'You cannot submit a proposal to your own project');
    }

    if (project.status !== 'open') {
      throw new HttpError(409, 'Cannot submit proposal to a closed or inactive project');
    }

    const existing = await proposalRepository.findByProjectAndFreelancer(projectId, actor.sub);
    if (existing) {
      throw new HttpError(409, 'You have already submitted a proposal for this project');
    }

    try {
      return await proposalRepository.create(projectId, actor.sub, input);
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        throw new HttpError(409, 'You have already submitted a proposal for this project');
      }
      throw err;
    }
  },

  async listForProject(projectId: string, actor: JwtPayload): Promise<IProposal[]> {
    const project = await projectService.getById(projectId);

    assertOwnership(project.clientId, actor, {
      allowAdmin: true,
      message: 'You may only view proposals for your own projects',
    });

    return proposalRepository.findByProjectId(projectId);
  },

  async listMine(actor: JwtPayload): Promise<IProposal[]> {
    return proposalRepository.findByFreelancerId(actor.sub);
  },

  async getById(proposalId: string, actor: JwtPayload): Promise<IProposal> {
    const proposal = await proposalRepository.findById(proposalId);
    if (!proposal) {
      throw new HttpError(404, 'Proposal not found');
    }

    const project = await projectService.getById(proposal.projectId.toString());
    assertParticipant([proposal.freelancerId, project.clientId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view this proposal',
    });

    return proposal;
  },

  async edit(
    proposalId: string,
    actor: JwtPayload,
    input: EditProposalInput,
  ): Promise<IProposal> {
    const proposal = await proposalRepository.findById(proposalId);
    if (!proposal) {
      throw new HttpError(404, 'Proposal not found');
    }

    assertOwnership(proposal.freelancerId, actor, {
      allowAdmin: false,
      message: 'Only the owning freelancer can edit this proposal',
    });

    if (proposal.status !== 'pending') {
      throw new HttpError(409, `Cannot edit proposal in status ${proposal.status}`);
    }

    const project = await projectService.getById(proposal.projectId.toString());
    if (project.status !== 'open') {
      throw new HttpError(409, 'Cannot edit proposal after project is no longer open');
    }

    const updated = await proposalRepository.updateFields(proposalId, input);
    if (!updated) {
      throw new HttpError(409, 'Proposal could not be updated in its current state');
    }
    return updated;
  },

  async withdraw(proposalId: string, actor: JwtPayload): Promise<IProposal> {
    const proposal = await proposalRepository.findById(proposalId);
    if (!proposal) {
      throw new HttpError(404, 'Proposal not found');
    }

    assertOwnership(proposal.freelancerId, actor, {
      allowAdmin: false,
      message: 'Only the owning freelancer can withdraw this proposal',
    });

    assertTransition(proposal.status, 'withdrawn');

    const updated = await proposalRepository.transitionStatus(
      proposalId,
      proposal.status,
      'withdrawn',
    );
    if (!updated) {
      throw new HttpError(409, 'Proposal state changed concurrently');
    }
    return updated;
  },

  async shortlist(proposalId: string, actor: JwtPayload): Promise<IProposal> {
    const proposal = await proposalRepository.findById(proposalId);
    if (!proposal) {
      throw new HttpError(404, 'Proposal not found');
    }

    const project = await projectService.getById(proposal.projectId.toString());
    assertOwnership(project.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can shortlist proposals for this project',
    });

    if (project.status !== 'open') {
      throw new HttpError(409, 'Cannot shortlist proposal when project is not open');
    }

    assertTransition(proposal.status, 'shortlisted');

    const updated = await proposalRepository.transitionStatus(
      proposalId,
      proposal.status,
      'shortlisted',
    );
    if (!updated) {
      throw new HttpError(409, 'Proposal state changed concurrently');
    }
    return updated;
  },

  async reject(proposalId: string, actor: JwtPayload): Promise<IProposal> {
    const proposal = await proposalRepository.findById(proposalId);
    if (!proposal) {
      throw new HttpError(404, 'Proposal not found');
    }

    const project = await projectService.getById(proposal.projectId.toString());
    assertOwnership(project.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can reject proposals for this project',
    });

    assertTransition(proposal.status, 'rejected');

    const updated = await proposalRepository.transitionStatus(
      proposalId,
      proposal.status,
      'rejected',
    );
    if (!updated) {
      throw new HttpError(409, 'Proposal state changed concurrently');
    }
    return updated;
  },

  /**
   * Atomically accepts one proposal in a single MongoDB transaction:
   *   1. Verifies client ownership & open project / acceptable proposal status
   *   2. Marks chosen proposal `accepted`
   *   3. Auto-rejects all other pending/shortlisted proposals on the project
   *   4. Moves project `open` -> `in_progress`
   *   5. Creates the active Contract
   * Unique partial indexes on `proposals` and `contracts` enforce the invariant
   * at the database layer even across concurrent transactions.
   */
  async accept(
    proposalId: string,
    actor: JwtPayload,
  ): Promise<{ proposal: IProposal; contract: IContract }> {
    try {
      return await runInTransaction(
        async (session) => {
          const proposal = await proposalRepository.findById(proposalId, session);
          if (!proposal) {
            throw new HttpError(404, 'Proposal not found');
          }

          const project = await projectService.getById(proposal.projectId.toString(), session);

          assertOwnership(project.clientId, actor, {
            allowAdmin: false,
            message: 'Only the owning client can accept proposals for this project',
          });

          if (project.status !== 'open') {
            throw new HttpError(409, 'Project is no longer open for proposal acceptance');
          }

          assertTransition(proposal.status, 'accepted');

          // Move project open -> in_progress inside the same transaction
          await projectService.transitionStatus(
            project._id.toString(),
            'open',
            'in_progress',
            session,
          );

          // Mark chosen proposal accepted
          const acceptedProposal = await proposalRepository.transitionStatus(
            proposalId,
            proposal.status,
            'accepted',
            session,
          );
          if (!acceptedProposal) {
            throw new HttpError(409, 'Proposal state changed concurrently');
          }

          // Auto-reject all other pending/shortlisted proposals on this project
          await proposalRepository.rejectOtherOpenProposals(
            project._id.toString(),
            proposalId,
            session,
          );

          // Create active Contract with initial audit history entry
          const contract = await contractService.createFromAcceptedProposal(
            {
              projectId: project._id.toString(),
              proposalId: acceptedProposal._id.toString(),
              clientId: project.clientId.toString(),
              freelancerId: acceptedProposal.freelancerId.toString(),
              agreedPaise: acceptedProposal.bidPaise,
              actorId: actor.sub,
              actorRole: actor.role,
            },
            session,
          );

          // Transactional outbox: enqueue notification job in the same transaction
          await jobRepository.enqueue(
            {
              type: JOB_TYPES.NOTIFY_PROPOSAL_ACCEPTED,
              idempotencyKey: `notify:proposal-accepted:${acceptedProposal._id.toString()}`,
              payload: {
                proposalId: acceptedProposal._id.toString(),
                projectId: project._id.toString(),
                clientId: project.clientId.toString(),
                freelancerId: acceptedProposal.freelancerId.toString(),
                agreedPaise: acceptedProposal.bidPaise,
              },
            },
            session,
          );

          return { proposal: acceptedProposal, contract };
        },
        { maxRetries: 6 },
      );
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        throw new HttpError(409, 'A proposal or contract has already been accepted for this project');
      }
      throw err;
    }
  },
};
