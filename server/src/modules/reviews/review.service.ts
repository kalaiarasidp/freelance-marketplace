/**
 * Review service — enforces completed-contract requirement, one review per party
 * per contract, audit logging, and Bayesian reputation aggregation.
 */
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertParticipant } from '../../utils/ownership';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { auditService } from '../audit/audit.service';
import { Contract } from '../contracts/contract.model';
import { contractRepository } from '../contracts/contract.repository';
import { Dispute } from '../disputes/dispute.model';
import { computeReputationScore, ReputationResult } from './reputation';
import { IReview } from './review.model';
import { reviewRepository } from './review.repository';
import { SubmitReviewInput } from './review.validation';

export const reviewService = {
  async submitForContract(
    contractId: string,
    actor: JwtPayload,
    input: SubmitReviewInput,
  ): Promise<IReview> {
    try {
      return await runInTransaction(async (session) => {
        const contract = await contractRepository.findById(contractId, session);
        if (!contract) {
          throw new HttpError(404, 'Contract not found');
        }

        assertParticipant([contract.clientId, contract.freelancerId], actor, {
          allowAdmin: false,
          message: 'Only contract parties can leave a review',
        });

        if (contract.status !== 'completed') {
          throw new HttpError(
            409,
            'Verified reviews can only be submitted after contract completion',
          );
        }

        const existing = await reviewRepository.findByContractAndReviewer(
          contractId,
          actor.sub,
          session,
        );
        if (existing) {
          throw new HttpError(409, 'You have already reviewed this contract');
        }

        const revieweeId =
          contract.clientId.toString() === actor.sub
            ? contract.freelancerId.toString()
            : contract.clientId.toString();

        const review = await reviewRepository.create(
          {
            contractId,
            projectId: contract.projectId.toString(),
            reviewerId: actor.sub,
            revieweeId,
            rating: input.rating,
            comment: input.comment,
            onTimeDelivery: input.onTimeDelivery,
          },
          session,
        );

        await auditService.record(
          {
            actorId: actor.sub,
            actorRole: actor.role,
            action: 'REVIEW_SUBMITTED',
            entityType: 'review',
            entityId: review._id.toString(),
            before: null,
            after: {
              contractId,
              revieweeId,
              rating: input.rating,
            },
          },
          session,
        );

        return review;
      });
    } catch (err) {
      if (isMongoDuplicateKeyError(err)) {
        throw new HttpError(409, 'You have already reviewed this contract');
      }
      throw err;
    }
  },

  async listForContract(contractId: string, actor: JwtPayload): Promise<IReview[]> {
    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }
    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
    });
    return reviewRepository.findByContractId(contractId);
  },

  async getUserReputation(userId: string): Promise<{
    userId: string;
    reputation: ReputationResult;
    reviewCount: number;
    avgRating: number;
  }> {
    const [reviews, contracts, disputes] = await Promise.all([
      reviewRepository.findByRevieweeId(userId),
      Contract.find({
        $or: [{ clientId: userId }, { freelancerId: userId }],
      }).select('status clientId freelancerId'),
      Dispute.find({ status: 'resolved' })
        .populate('contractId', 'clientId freelancerId')
        .select('outcome contractId'),
    ]);

    const reviewCount = reviews.length;
    const avgRating =
      reviewCount > 0
        ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
        : 0;
    const onTimeDeliveries = reviews.filter((r) => r.onTimeDelivery).length;

    const completedContracts = contracts.filter((c) => c.status === 'completed').length;
    const cancelledContracts = contracts.filter((c) => c.status === 'cancelled').length;

    let disputesTotal = 0;
    let disputesLost = 0;
    for (const d of disputes) {
      const c = d.contractId as unknown as {
        clientId?: { toString(): string };
        freelancerId?: { toString(): string };
      } | null;
      if (!c) continue;
      const isClient = c.clientId?.toString() === userId;
      const isFreelancer = c.freelancerId?.toString() === userId;
      if (!isClient && !isFreelancer) continue;

      disputesTotal++;
      if (isFreelancer && d.outcome === 'refund_to_client') disputesLost++;
      if (isClient && d.outcome === 'release_to_freelancer') disputesLost++;
    }

    const reputation = computeReputationScore({
      avgRating,
      reviewCount,
      completedContracts,
      onTimeDeliveries,
      cancelledContracts,
      totalContracts: contracts.length,
      disputesLost,
      disputesTotal,
    });

    return {
      userId,
      reputation,
      reviewCount,
      avgRating: Math.round(avgRating * 100) / 100,
    };
  },
};
