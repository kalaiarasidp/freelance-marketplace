/**
 * Pure feasibility assessment — zero database access.
 *
 * Effort Estimation Formula & Assumptions:
 *   estimatedEffortHours = max(
 *     8,
 *     12 + (requiredSkills.length * 8) + min(120, round((budgetMaxPaise / 100_000) * 2))
 *   )
 *
 * Assumptions (explicitly documented for transparency):
 *   1. Base overhead is 12h (onboarding, architecture, testing, handoff).
 *   2. Each normalized skill adds 8h of marginal integration surface area.
 *   3. Max budget correlates linearly with expected scope (~2h per ₹1,000),
 *      capped at 120h to prevent high-value short engagements from skewing.
 *   4. Single-freelancer execution model without holiday calendar adjustments.
 */
import { AllowedSkill } from '../../constants/skills';
import { AvailabilityStatus } from '../profiles/profile.model';

export type FeasibilityStatus = 'feasible' | 'at_risk' | 'unrealistic';

export type FeasibilitySuggestion =
  | 'extend_deadline'
  | 'split_into_milestones'
  | 'reduce_scope';

export interface FeasibilityProjectInput {
  requiredSkills: ReadonlyArray<AllowedSkill>;
  budgetMinPaise: number;
  budgetMaxPaise: number;
  deadline: Date;
  /** Optional explicit effort override (hours). */
  estimatedEffortHours?: number;
}

export interface FeasibilityFreelancerInput {
  ratePaise: number;
  availability: AvailabilityStatus;
  weeklyCapacityHours: number;
  activeWorkloadHours: number;
}

export interface FeasibilityResult {
  status: FeasibilityStatus;
  estimatedEffortHours: number;
  estimatedCostPaise: number;
  freeWeeklyHours: number;
  daysRemaining: number;
  availableHoursBeforeDeadline: number;
  utilizationRatio: number;
  budgetRatio: number;
  reasons: string[];
  suggestions: FeasibilitySuggestion[];
  assumptions: string[];
}

export const EFFORT_ASSUMPTIONS: string[] = [
  'Base project setup/communication overhead is 12 hours (minimum 8h total).',
  'Each distinct required skill adds 8 hours of implementation/integration effort.',
  'Max budget adds ~2 hours per 100,000 paise (₹1,000), capped at 120 hours.',
  'Assumes continuous weekly availability without public-holiday adjustments.',
];

export function estimateProjectEffortHours(project: FeasibilityProjectInput): number {
  if (project.estimatedEffortHours !== undefined) {
    return Math.max(1, Math.round(project.estimatedEffortHours));
  }
  const baseHours = 12;
  const skillHours = project.requiredSkills.length * 8;
  const budgetComplexityHours = Math.min(
    120,
    Math.round((project.budgetMaxPaise / 100_000) * 2),
  );
  return Math.max(8, baseHours + skillHours + budgetComplexityHours);
}

function addUniqueSuggestion(
  list: FeasibilitySuggestion[],
  item: FeasibilitySuggestion,
): void {
  if (!list.includes(item)) {
    list.push(item);
  }
}

export function assessFeasibility(
  project: FeasibilityProjectInput,
  freelancer: FeasibilityFreelancerInput,
  now: Date = new Date(),
): FeasibilityResult {
  const estimatedEffortHours = estimateProjectEffortHours(project);
  const freeWeeklyHours = Math.max(
    0,
    freelancer.weeklyCapacityHours - freelancer.activeWorkloadHours,
  );
  const msRemaining = project.deadline.getTime() - now.getTime();
  const daysRemaining = Math.max(0, Number((msRemaining / 86_400_000).toFixed(2)));
  const weeksRemaining = daysRemaining / 7;

  const availableHoursBeforeDeadline = Number((freeWeeklyHours * weeksRemaining).toFixed(2));
  const utilizationRatio =
    availableHoursBeforeDeadline > 0
      ? Number((estimatedEffortHours / availableHoursBeforeDeadline).toFixed(4))
      : Number.POSITIVE_INFINITY;

  const estimatedCostPaise = estimatedEffortHours * freelancer.ratePaise;
  const budgetRatio =
    project.budgetMaxPaise > 0
      ? Number((estimatedCostPaise / project.budgetMaxPaise).toFixed(4))
      : Number.POSITIVE_INFINITY;

  const reasons: string[] = [];
  const suggestions: FeasibilitySuggestion[] = [];
  let status: FeasibilityStatus = 'feasible';

  const markAtRisk = () => {
    if (status === 'feasible') status = 'at_risk';
  };
  const markUnrealistic = () => {
    status = 'unrealistic';
  };

  if (freelancer.availability === 'unavailable') {
    markUnrealistic();
    reasons.push('Freelancer is currently marked unavailable.');
    addUniqueSuggestion(suggestions, 'extend_deadline');
  } else if (freelancer.availability === 'busy') {
    markAtRisk();
    reasons.push('Freelancer is marked busy and has limited bandwidth.');
    addUniqueSuggestion(suggestions, 'split_into_milestones');
  }

  if (daysRemaining <= 0) {
    markUnrealistic();
    reasons.push('Project deadline has already passed.');
    addUniqueSuggestion(suggestions, 'extend_deadline');
  } else if (freeWeeklyHours <= 0) {
    markUnrealistic();
    reasons.push(
      `Freelancer has 0 free weekly hours (${freelancer.activeWorkloadHours}/${freelancer.weeklyCapacityHours}h committed).`,
    );
    addUniqueSuggestion(suggestions, 'extend_deadline');
    addUniqueSuggestion(suggestions, 'split_into_milestones');
  } else if (utilizationRatio > 1.25) {
    markUnrealistic();
    reasons.push(
      `Estimated effort (${estimatedEffortHours}h) far exceeds available capacity before deadline (${availableHoursBeforeDeadline}h).`,
    );
    addUniqueSuggestion(suggestions, 'extend_deadline');
    addUniqueSuggestion(suggestions, 'reduce_scope');
    addUniqueSuggestion(suggestions, 'split_into_milestones');
  } else if (utilizationRatio > 0.85) {
    markAtRisk();
    reasons.push(
      `Tight schedule: estimated ${estimatedEffortHours}h uses ${Math.round(utilizationRatio * 100)}% of ${availableHoursBeforeDeadline}h available before deadline.`,
    );
    addUniqueSuggestion(suggestions, 'extend_deadline');
    addUniqueSuggestion(suggestions, 'split_into_milestones');
  }

  if (budgetRatio > 1.5) {
    markUnrealistic();
    reasons.push(
      `Estimated cost (${estimatedCostPaise} paise) exceeds max budget (${project.budgetMaxPaise} paise) by >50%.`,
    );
    addUniqueSuggestion(suggestions, 'reduce_scope');
    addUniqueSuggestion(suggestions, 'split_into_milestones');
  } else if (budgetRatio > 1.0) {
    markAtRisk();
    reasons.push(
      `Estimated cost (${estimatedCostPaise} paise) slightly exceeds max budget (${project.budgetMaxPaise} paise).`,
    );
    addUniqueSuggestion(suggestions, 'split_into_milestones');
    addUniqueSuggestion(suggestions, 'reduce_scope');
  }

  if (estimatedEffortHours >= 60 && status === 'feasible') {
    addUniqueSuggestion(suggestions, 'split_into_milestones');
  }

  if (reasons.length === 0) {
    reasons.push(
      `Sufficient capacity (${availableHoursBeforeDeadline}h available for ~${estimatedEffortHours}h effort) and compatible budget.`,
    );
  }

  return {
    status,
    estimatedEffortHours,
    estimatedCostPaise,
    freeWeeklyHours,
    daysRemaining,
    availableHoursBeforeDeadline,
    utilizationRatio,
    budgetRatio,
    reasons,
    suggestions,
    assumptions: EFFORT_ASSUMPTIONS,
  };
}
