/**
 * Dispute service — opening disputes, appending evidence, admin resolution,
 * contract status transitions, and append-only audit logging.
 */
import { Types } from 'mongoose';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertParticipant } from '../../utils/ownership';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { auditService } from '../audit/audit.service';
import { contractRepository } from '../contracts/contract.repository';
import { contractService } from '../contracts/contract.service';
import { uploadRepository } from '../uploads/upload.repository';
import { DisputeOutcome, DisputeStatus, IDispute } from './dispute.model';
import { disputeRepository } from './dispute.repository';
import { OpenDisputeInput, ResolveDisputeInput, SubmitEvidenceInput } from './dispute.validation';

const OUTCOME_TO_CONTRACT_STATUS: Record<DisputeOutcome, 'active' | 'cancelled'> = {
  release_to_freelancer: 'active',
  resume_contract: 'active',
  refund_to_client: 'cancelled',
  cancel_contract: 'cancelled',
};

export const disputeService = {
  async openForContract(
    contractId: string,
    actor: JwtPayload,
    input: OpenDisputeInput,
  ): Promise<IDispute> {
    if (actor.role !== 'client' && actor.role !== 'freelancer') {
      throw new HttpError(403, 'Only contract parties can open a dispute');
    }

    try {
      return await runInTransaction(async (session) => {
        const contract = await contractRepository.findById(contractId, session);
        if (!contract) {
          throw new HttpError(404, 'Contract not found');
        }

        assertParticipant([contract.clientId, contract.freelancerId], actor, {
          allowAdmin: false,
          message: 'Only parties to this contract can open a dispute',
        });

        if (contract.status !== 'active') {
          throw new HttpError(409, 'Disputes can only be opened on active contracts');
        }

        await contractService.transitionStatus({
          contractId,
          toStatus: 'disputed',
          actor,
          reason: input.reason,
          session,
        });

        const dispute = await disputeRepository.create(
          {
            contractId,
            openedBy: actor.sub,
            openedByRole: actor.role as 'client' | 'freelancer',
            reason: input.reason,
          },
          session,
        );

        await auditService.record(
          {
            actorId: actor.sub,
            actorRole: actor.role,
            action: 'DISPUTE_OPENED',
            entityType: 'dispute',
            entityId: dispute._id.toString(),
            before: null,
            after: { contractId, status: dispute.status, reason: dispute.reason },
          },
          session,
        );

        return dispute;
      });
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        throw new HttpError(409, 'An unresolved dispute already exists for this contract');
      }
      throw err;
    }
  },

  async submitEvidence(
    disputeId: string,
    actor: JwtPayload,
    input: SubmitEvidenceInput,
  ): Promise<IDispute> {
    return runInTransaction(async (session) => {
      const dispute = await disputeRepository.findById(disputeId, session);
      if (!dispute) {
        throw new HttpError(404, 'Dispute not found');
      }

      const contract = await contractRepository.findById(dispute.contractId.toString(), session);
      if (!contract) {
        throw new HttpError(404, 'Associated contract not found');
      }

      assertParticipant([contract.clientId, contract.freelancerId], actor, {
        allowAdmin: false,
        message: 'Only contract parties can submit dispute evidence',
      });

      if (dispute.status === 'resolved') {
        throw new HttpError(409, 'Cannot submit evidence to a resolved dispute');
      }

      if (input.uploadId) {
        const upload = await uploadRepository.findById(input.uploadId, session);
        if (!upload) {
          throw new HttpError(404, 'Referenced upload not found');
        }
        if (upload.contractId.toString() !== contract._id.toString()) {
          throw new HttpError(403, 'Upload does not belong to the disputed contract');
        }
      }

      const updated = await disputeRepository.appendEvidence(
        disputeId,
        {
          submittedBy: new Types.ObjectId(actor.sub),
          submittedByRole: actor.role,
          text: input.text,
          uploadId: input.uploadId ? new Types.ObjectId(input.uploadId) : undefined,
        },
        session,
      );

      if (!updated) {
        throw new HttpError(409, 'Dispute cannot accept evidence in its current state');
      }

      await auditService.record(
        {
          actorId: actor.sub,
          actorRole: actor.role,
          action: 'DISPUTE_EVIDENCE_SUBMITTED',
          entityType: 'dispute',
          entityId: disputeId,
          before: { status: dispute.status, evidenceCount: dispute.evidence.length },
          after: {
            status: updated.status,
            evidenceCount: updated.evidence.length,
            uploadId: input.uploadId ?? null,
          },
        },
        session,
      );

      return updated;
    });
  },

  async resolve(
    disputeId: string,
    actor: JwtPayload,
    input: ResolveDisputeInput,
  ): Promise<IDispute> {
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Only an admin can resolve a dispute');
    }

    return runInTransaction(async (session) => {
      const dispute = await disputeRepository.findById(disputeId, session);
      if (!dispute) {
        throw new HttpError(404, 'Dispute not found');
      }

      if (dispute.status === 'resolved') {
        throw new HttpError(409, 'Dispute has already been resolved');
      }

      const updated = await disputeRepository.resolve(
        disputeId,
        {
          outcome: input.outcome,
          resolutionNotes: input.resolutionNotes,
          resolvedBy: actor.sub,
        },
        session,
      );

      if (!updated) {
        throw new HttpError(409, 'Dispute was resolved concurrently');
      }

      const nextContractStatus = OUTCOME_TO_CONTRACT_STATUS[input.outcome];
      await contractService.transitionStatus({
        contractId: dispute.contractId.toString(),
        toStatus: nextContractStatus,
        actor,
        reason: input.resolutionNotes,
        session,
      });

      await auditService.record(
        {
          actorId: actor.sub,
          actorRole: actor.role,
          action: 'DISPUTE_RESOLVED',
          entityType: 'dispute',
          entityId: disputeId,
          before: { status: dispute.status },
          after: {
            status: updated.status,
            outcome: updated.outcome,
            nextContractStatus,
          },
        },
        session,
      );

      return updated;
    });
  },

  async getById(disputeId: string, actor: JwtPayload): Promise<IDispute> {
    const dispute = await disputeRepository.findById(disputeId);
    if (!dispute) {
      throw new HttpError(404, 'Dispute not found');
    }
    const contract = await contractRepository.findById(dispute.contractId.toString());
    if (!contract) {
      throw new HttpError(404, 'Associated contract not found');
    }
    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view this dispute',
    });
    return dispute;
  },

  async listForContract(contractId: string, actor: JwtPayload): Promise<IDispute[]> {
    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }
    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to view disputes for this contract',
    });
    return disputeRepository.findByContractId(contractId);
  },

  async listAllForAdmin(actor: JwtPayload, status?: DisputeStatus): Promise<IDispute[]> {
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Only admins can list all platform disputes');
    }
    return disputeRepository.findAllForAdmin(status);
  },
};
