/**
 * Pure reputation scoring formula — zero database access.
 *
 * Formula (all components normalized to [0, 1]):
 *
 * 1. Bayesian-adjusted rating (prior weight C = 10, prior mean m = 3.5):
 *      bayesianRating = (10 * 3.5 + avgRating * reviewCount) / (10 + reviewCount)
 *      bayesianNorm   = bayesianRating / 5
 *    Prevents a single 5-star review (3.636/5) from outranking 100 strong 4.8-star
 *    reviews (4.682/5).
 *
 * 2. Smoothed on-time delivery rate (prior weight = 2, prior mean = 0.8):
 *      onTimeRate = (onTimeDeliveries + 2 * 0.8) / (completedContracts + 2)
 *
 * 3. Cancellation reliability penalty:
 *      cancellationRate     = cancelledContracts / max(1, totalContracts)
 *      reliabilityComponent = max(0, 1 - 1.5 * cancellationRate)
 *
 * 4. Dispute outcome factor:
 *      disputePenalty   = (disputesLost * 0.25 + disputesNonLost * 0.05) / max(1, totalContracts)
 *      disputeComponent = max(0, 1 - disputePenalty)
 *
 * 5. Composite reputation score (design weights: 55% rating, 20% on-time,
 *    15% reliability, 10% dispute outcomes):
 *      score01    = 0.55*bayesianNorm + 0.20*onTimeRate + 0.15*reliabilityComponent + 0.10*disputeComponent
 *      score100   = round(score01 * 100, 2)
 */
export interface ReputationInput {
  avgRating: number;
  reviewCount: number;
  completedContracts: number;
  onTimeDeliveries: number;
  cancelledContracts: number;
  totalContracts: number;
  disputesLost: number;
  disputesTotal: number;
}

export interface ReputationBreakdown {
  bayesianRating: number;
  bayesianNorm: number;
  onTimeRate: number;
  cancellationRate: number;
  reliabilityComponent: number;
  disputeComponent: number;
}

export interface ReputationResult {
  score01: number;
  score100: number;
  breakdown: ReputationBreakdown;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function round4(val: number): number {
  return Math.round(val * 10_000) / 10_000;
}

export function computeReputationScore(input: ReputationInput): ReputationResult {
  const priorWeight = 10;
  const priorMean = 3.5;

  const safeReviews = Math.max(0, input.reviewCount);
  const safeRating = Math.max(0, Math.min(5, input.avgRating));
  const bayesianRating =
    (priorWeight * priorMean + safeRating * safeReviews) / (priorWeight + safeReviews);
  const bayesianNorm = clamp01(bayesianRating / 5);

  const safeCompleted = Math.max(0, input.completedContracts);
  const safeOnTime = Math.max(0, Math.min(safeCompleted, input.onTimeDeliveries));
  const onTimeRate = clamp01((safeOnTime + 2 * 0.8) / (safeCompleted + 2));

  const denomContracts = Math.max(1, input.totalContracts);
  const safeCancelled = Math.max(0, input.cancelledContracts);
  const cancellationRate = clamp01(safeCancelled / denomContracts);
  const reliabilityComponent = clamp01(1 - 1.5 * cancellationRate);

  const safeDisputesTotal = Math.max(0, input.disputesTotal);
  const safeDisputesLost = Math.max(0, Math.min(safeDisputesTotal, input.disputesLost));
  const nonLostDisputes = safeDisputesTotal - safeDisputesLost;
  const disputePenalty =
    (safeDisputesLost * 0.25 + nonLostDisputes * 0.05) / denomContracts;
  const disputeComponent = clamp01(1 - disputePenalty);

  const score01 = round4(
    clamp01(
      0.55 * bayesianNorm +
        0.2 * onTimeRate +
        0.15 * reliabilityComponent +
        0.1 * disputeComponent,
    ),
  );

  return {
    score01,
    score100: Math.round(score01 * 10_000) / 100,
    breakdown: {
      bayesianRating: round4(bayesianRating),
      bayesianNorm: round4(bayesianNorm),
      onTimeRate: round4(onTimeRate),
      cancellationRate: round4(cancellationRate),
      reliabilityComponent: round4(reliabilityComponent),
      disputeComponent: round4(disputeComponent),
    },
  };
}
