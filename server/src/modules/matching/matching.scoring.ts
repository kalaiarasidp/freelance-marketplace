/**
 * Pure freelancer-project matching & scoring engine — zero database access.
 *
 * All 6 factors are normalized to [0, 1].
 * Default weights (35 / 20 / 15 / 15 / 10 / 5) are explicit DESIGN CHOICES,
 * not empirically proven optimal values, and can be overridden per call.
 */
import { AllowedSkill } from '../../constants/skills';
import { AvailabilityStatus } from '../profiles/profile.model';
import { estimateProjectEffortHours } from './matching.feasibility';

export interface MatchingWeights {
  skillCoverage: number;
  experienceRelevance: number;
  reputation: number;
  availability: number;
  budgetCompatibility: number;
  deliveryHistory: number;
}

/**
 * Starting default weights (sum = 100).
 * NOTE: These are engineering design choices, NOT empirically proven values.
 */
export const DEFAULT_MATCHING_WEIGHTS: MatchingWeights = {
  skillCoverage: 35,
  experienceRelevance: 20,
  reputation: 15,
  availability: 15,
  budgetCompatibility: 10,
  deliveryHistory: 5,
};

export interface MatchingProjectInput {
  id: string;
  requiredSkills: ReadonlyArray<AllowedSkill>;
  budgetMinPaise: number;
  budgetMaxPaise: number;
  deadline: Date;
  estimatedEffortHours?: number;
}

export interface MatchingFreelancerInput {
  userId: string;
  name?: string;
  skills: ReadonlyArray<AllowedSkill>;
  ratePaise: number;
  availability: AvailabilityStatus;
  weeklyCapacityHours: number;
  activeWorkloadHours: number;
  completedContractsCount: number;
  avgRating: number;
  reviewCount: number;
  /** Optional explicit 0..1 on-time delivery ratio. */
  onTimeDeliveryRate?: number;
}

export interface FactorBreakdown {
  skillCoverage: number;
  experienceRelevance: number;
  reputation: number;
  availability: number;
  budgetCompatibility: number;
  deliveryHistory: number;
}

export interface FreelancerScoreResult {
  userId: string;
  score: number;
  weightsUsed: MatchingWeights;
  factorBreakdown: FactorBreakdown;
  matchedSkills: AllowedSkill[];
  missingSkills: AllowedSkill[];
  bayesianRating: number;
  explanation: string;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function round4(val: number): number {
  return Math.round(val * 10_000) / 10_000;
}

/**
 * Bayesian-adjusted rating on a 0..5 scale:
 *   (C * m + R * v) / (C + v)
 * with prior weight C = 5 and prior mean m = 3.8.
 * Prevents a 5.0 rating from 1 review from dominating 4.8 over 20 reviews.
 */
export function computeBayesianRating(avgRating: number, reviewCount: number): number {
  const priorWeight = 5;
  const priorMean = 3.8;
  const safeCount = Math.max(0, reviewCount);
  const safeRating = Math.max(0, Math.min(5, avgRating));
  return (priorWeight * priorMean + safeRating * safeCount) / (priorWeight + safeCount);
}

export function scoreFreelancerForProject(
  project: MatchingProjectInput,
  freelancer: MatchingFreelancerInput,
  weights: MatchingWeights = DEFAULT_MATCHING_WEIGHTS,
): FreelancerScoreResult {
  const requiredSet = Array.from(new Set(project.requiredSkills));
  const freelancerSet = new Set(freelancer.skills);

  const matchedSkills = requiredSet.filter((s) => freelancerSet.has(s));
  const missingSkills = requiredSet.filter((s) => !freelancerSet.has(s));

  // 1. Skill coverage (0..1)
  const skillCoverage =
    requiredSet.length > 0 ? matchedSkills.length / requiredSet.length : 1;

  // 2. Experience relevance (0..1) — zero if no skills match
  const contractDepth = Math.min(
    1,
    Math.log1p(Math.max(0, freelancer.completedContractsCount)) / Math.log1p(15),
  );
  const experienceRelevance =
    skillCoverage === 0 ? 0 : clamp01(0.7 * contractDepth + 0.3 * skillCoverage);

  // 3. Reputation (0..1) — Bayesian-adjusted rating
  const bayesianRating = computeBayesianRating(
    freelancer.avgRating,
    freelancer.reviewCount,
  );
  const reputation = clamp01(bayesianRating / 5);

  // 4. Availability (0..1)
  const freeHours = Math.max(
    0,
    freelancer.weeklyCapacityHours - freelancer.activeWorkloadHours,
  );
  const capacityRatio =
    freelancer.weeklyCapacityHours > 0
      ? Math.min(1, freeHours / freelancer.weeklyCapacityHours)
      : 0;
  const statusMultiplier =
    freelancer.availability === 'available'
      ? 1
      : freelancer.availability === 'busy'
        ? 0.5
        : 0;
  const availability = clamp01(statusMultiplier * (0.4 + 0.6 * capacityRatio));

  // 5. Budget compatibility (0..1)
  const effortHours = estimateProjectEffortHours(project);
  const impliedMaxHourlyPaise = project.budgetMaxPaise / effortHours;
  const impliedMinHourlyPaise = project.budgetMinPaise / effortHours;
  let budgetCompatibility: number;
  if (impliedMaxHourlyPaise <= 0) {
    budgetCompatibility = 0;
  } else if (freelancer.ratePaise <= impliedMaxHourlyPaise) {
    budgetCompatibility =
      freelancer.ratePaise < impliedMinHourlyPaise * 0.5 ? 0.85 : 1;
  } else {
    const overageRatio =
      (freelancer.ratePaise - impliedMaxHourlyPaise) / impliedMaxHourlyPaise;
    budgetCompatibility = clamp01(1 - overageRatio);
  }

  // 6. Delivery history (0..1)
  let deliveryHistory: number;
  if (freelancer.onTimeDeliveryRate !== undefined) {
    deliveryHistory = clamp01(freelancer.onTimeDeliveryRate);
  } else if (freelancer.completedContractsCount <= 0) {
    deliveryHistory = 0.5; // neutral baseline for newcomers
  } else {
    const ratingFactor = freelancer.reviewCount > 0 ? freelancer.avgRating / 5 : 0.8;
    const volumeFactor = Math.min(1, freelancer.completedContractsCount / 10);
    deliveryHistory = clamp01(0.5 + 0.5 * volumeFactor * ratingFactor);
  }

  const factorBreakdown: FactorBreakdown = {
    skillCoverage: round4(skillCoverage),
    experienceRelevance: round4(experienceRelevance),
    reputation: round4(reputation),
    availability: round4(availability),
    budgetCompatibility: round4(budgetCompatibility),
    deliveryHistory: round4(deliveryHistory),
  };

  const weightSum =
    weights.skillCoverage +
    weights.experienceRelevance +
    weights.reputation +
    weights.availability +
    weights.budgetCompatibility +
    weights.deliveryHistory;

  const rawWeighted =
    factorBreakdown.skillCoverage * weights.skillCoverage +
    factorBreakdown.experienceRelevance * weights.experienceRelevance +
    factorBreakdown.reputation * weights.reputation +
    factorBreakdown.availability * weights.availability +
    factorBreakdown.budgetCompatibility * weights.budgetCompatibility +
    factorBreakdown.deliveryHistory * weights.deliveryHistory;

  const score = weightSum > 0 ? round4(rawWeighted / weightSum) : 0;

  const skillSummary =
    matchedSkills.length > 0
      ? `Matched ${matchedSkills.length}/${requiredSet.length} skills (${matchedSkills.join(', ')}${
          missingSkills.length > 0 ? `; missing: ${missingSkills.join(', ')}` : ''
        })`
      : `Matched 0/${requiredSet.length} required skills`;

  const budgetSummary =
    budgetCompatibility >= 0.9
      ? 'rate within estimated budget'
      : budgetCompatibility >= 0.5
        ? 'rate slightly above estimated budget'
        : 'rate significantly above estimated budget';

  const explanation =
    `${skillSummary}; ` +
    `${freelancer.completedContractsCount} completed contracts (Bayesian rating ${bayesianRating.toFixed(2)}/5); ` +
    `${freelancer.availability} (${freeHours}h/wk free of ${freelancer.weeklyCapacityHours}h); ` +
    `${budgetSummary}.`;

  return {
    userId: freelancer.userId,
    score,
    weightsUsed: weights,
    factorBreakdown,
    matchedSkills,
    missingSkills,
    bayesianRating: round4(bayesianRating),
    explanation,
  };
}

export interface RankedFreelancer<T extends MatchingFreelancerInput = MatchingFreelancerInput> {
  freelancer: T;
  match: FreelancerScoreResult;
}

/**
 * Scores and sorts freelancers deterministically:
 *   1. score DESC
 *   2. skillCoverage DESC
 *   3. completedContractsCount DESC
 *   4. userId ASC (total tie-breaker)
 */
export function rankFreelancersForProject<T extends MatchingFreelancerInput>(
  project: MatchingProjectInput,
  freelancers: ReadonlyArray<T>,
  weights: MatchingWeights = DEFAULT_MATCHING_WEIGHTS,
): Array<RankedFreelancer<T>> {
  const scored = freelancers.map((freelancer) => ({
    freelancer,
    match: scoreFreelancerForProject(project, freelancer, weights),
  }));

  scored.sort((a, b) => {
    if (b.match.score !== a.match.score) {
      return b.match.score - a.match.score;
    }
    if (b.match.factorBreakdown.skillCoverage !== a.match.factorBreakdown.skillCoverage) {
      return b.match.factorBreakdown.skillCoverage - a.match.factorBreakdown.skillCoverage;
    }
    if (b.freelancer.completedContractsCount !== a.freelancer.completedContractsCount) {
      return b.freelancer.completedContractsCount - a.freelancer.completedContractsCount;
    }
    return a.freelancer.userId.localeCompare(b.freelancer.userId);
  });

  return scored;
}
