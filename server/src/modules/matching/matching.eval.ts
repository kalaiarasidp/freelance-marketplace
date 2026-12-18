/**
 * Offline evaluation on a synthetic labelled dataset using Precision@K and NDCG@K.
 *
 * Metrics explained:
 * - Precision@K: Fraction of the top-K recommended freelancers that are marked
 *   relevant (relevance grade > 0). Simple, ignores rank order within top K.
 * - NDCG@K (Normalized Discounted Cumulative Gain): Rewards placing *higher-grade*
 *   relevant freelancers (grade 3 before grade 1) near the very top (position 1 > 2 > 3),
 *   normalized against the ideal possible ranking (0..1).
 *
 * What this synthetic dataset CANNOT prove (honest limitations):
 * 1. Labels were hand-authored alongside the heuristics — high scores show internal
 *    consistency with our assumptions, NOT real-world predictive accuracy.
 * 2. It cannot prove higher client hire rates, faster delivery, or revenue lift.
 *    Real validation requires historical hire logs or online A/B experiments.
 *
 * Run via: `npm run eval:matching --workspace=server`
 */
import {
  DEFAULT_MATCHING_WEIGHTS,
  MatchingFreelancerInput,
  MatchingProjectInput,
  MatchingWeights,
  rankFreelancersForProject,
} from './matching.scoring';

export interface LabelledProjectCase {
  project: MatchingProjectInput;
  candidates: MatchingFreelancerInput[];
  /** Graded relevance labels: 0 = irrelevant, 1 = weak, 2 = good, 3 = ideal. */
  relevanceGrades: Record<string, number>;
}

const DEADLINE_30D = new Date(Date.now() + 30 * 86_400_000);

function makeFl(
  userId: string,
  skills: MatchingFreelancerInput['skills'],
  ratePaise: number,
  availability: MatchingFreelancerInput['availability'],
  weeklyCapacityHours: number,
  activeWorkloadHours: number,
  completedContractsCount: number,
  avgRating: number,
  reviewCount: number,
): MatchingFreelancerInput {
  return {
    userId,
    skills,
    ratePaise,
    availability,
    weeklyCapacityHours,
    activeWorkloadHours,
    completedContractsCount,
    avgRating,
    reviewCount,
  };
}

const SHARED_POOL: MatchingFreelancerInput[] = [
  makeFl('fl-ts-node-sr', ['typescript', 'nodejs', 'mongodb', 'express'], 200_000, 'available', 40, 10, 14, 4.9, 12),
  makeFl('fl-ts-node-mid', ['typescript', 'nodejs', 'postgresql'], 150_000, 'available', 35, 10, 5, 4.5, 5),
  makeFl('fl-react-ts', ['react', 'typescript', 'tailwind-css', 'nextjs'], 180_000, 'available', 40, 5, 10, 4.8, 9),
  makeFl('fl-react-busy', ['react', 'typescript', 'figma'], 160_000, 'busy', 30, 22, 8, 4.7, 7),
  makeFl('fl-k8s-devops', ['kubernetes', 'docker', 'aws', 'go'], 240_000, 'available', 40, 10, 11, 4.8, 10),
  makeFl('fl-python-ml', ['python', 'fastapi', 'docker', 'postgresql'], 210_000, 'available', 35, 5, 9, 4.6, 8),
  makeFl('fl-uiux-top', ['figma', 'ui-ux', 'tailwind-css'], 140_000, 'available', 30, 5, 16, 4.95, 15),
  makeFl('fl-unavail-star', ['typescript', 'nodejs', 'mongodb', 'react'], 180_000, 'unavailable', 40, 40, 25, 5.0, 22),
  makeFl('fl-overpriced', ['typescript', 'nodejs', 'mongodb'], 900_000, 'available', 40, 0, 12, 4.7, 10),
  makeFl('fl-newcomer-ts', ['typescript', 'react', 'nodejs'], 120_000, 'available', 40, 0, 0, 0, 0),
];

export const SYNTHETIC_MATCHING_DATASET: LabelledProjectCase[] = [
  {
    project: {
      id: 'eval-proj-1',
      requiredSkills: ['typescript', 'nodejs', 'mongodb'],
      budgetMinPaise: 5_000_000,
      budgetMaxPaise: 12_000_000,
      deadline: DEADLINE_30D,
      estimatedEffortHours: 40,
    },
    candidates: SHARED_POOL,
    relevanceGrades: {
      'fl-ts-node-sr': 3,
      'fl-newcomer-ts': 2,
      'fl-ts-node-mid': 2,
      'fl-overpriced': 1,
      'fl-unavail-star': 0,
    },
  },
  {
    project: {
      id: 'eval-proj-2',
      requiredSkills: ['react', 'typescript', 'tailwind-css'],
      budgetMinPaise: 4_000_000,
      budgetMaxPaise: 9_000_000,
      deadline: DEADLINE_30D,
      estimatedEffortHours: 40,
    },
    candidates: SHARED_POOL,
    relevanceGrades: {
      'fl-react-ts': 3,
      'fl-newcomer-ts': 2,
      'fl-react-busy': 2,
      'fl-uiux-top': 1,
    },
  },
  {
    project: {
      id: 'eval-proj-3',
      requiredSkills: ['kubernetes', 'docker', 'aws'],
      budgetMinPaise: 8_000_000,
      budgetMaxPaise: 15_000_000,
      deadline: DEADLINE_30D,
      estimatedEffortHours: 50,
    },
    candidates: SHARED_POOL,
    relevanceGrades: {
      'fl-k8s-devops': 3,
      'fl-python-ml': 1,
    },
  },
  {
    project: {
      id: 'eval-proj-4',
      requiredSkills: ['figma', 'ui-ux'],
      budgetMinPaise: 2_500_000,
      budgetMaxPaise: 6_000_000,
      deadline: DEADLINE_30D,
      estimatedEffortHours: 30,
    },
    candidates: SHARED_POOL,
    relevanceGrades: {
      'fl-uiux-top': 3,
      'fl-react-busy': 1,
    },
  },
  {
    project: {
      id: 'eval-proj-5',
      requiredSkills: ['python', 'fastapi', 'postgresql'],
      budgetMinPaise: 5_000_000,
      budgetMaxPaise: 10_000_000,
      deadline: DEADLINE_30D,
      estimatedEffortHours: 40,
    },
    candidates: SHARED_POOL,
    relevanceGrades: {
      'fl-python-ml': 3,
      'fl-ts-node-mid': 1,
    },
  },
];

export function precisionAtK(
  rankedUserIds: ReadonlyArray<string>,
  relevanceGrades: Record<string, number>,
  k: number,
): number {
  const topK = rankedUserIds.slice(0, k);
  if (topK.length === 0) return 0;
  const relevantHits = topK.filter((id) => (relevanceGrades[id] ?? 0) > 0).length;
  return relevantHits / topK.length;
}

export function ndcgAtK(
  rankedUserIds: ReadonlyArray<string>,
  relevanceGrades: Record<string, number>,
  k: number,
): number {
  const dcg = (ids: ReadonlyArray<string>): number =>
    ids.slice(0, k).reduce((sum, id, idx) => {
      const rel = relevanceGrades[id] ?? 0;
      const gain = Math.pow(2, rel) - 1;
      const discount = Math.log2(idx + 2); // idx=0 => log2(2)=1
      return sum + gain / discount;
    }, 0);

  const actualDcg = dcg(rankedUserIds);
  const idealOrder = Object.keys(relevanceGrades).sort(
    (a, b) => (relevanceGrades[b] ?? 0) - (relevanceGrades[a] ?? 0),
  );
  const idealDcg = dcg(idealOrder);
  return idealDcg === 0 ? 0 : actualDcg / idealDcg;
}

export interface WeightConfigEvaluation {
  name: string;
  weights: MatchingWeights;
  precisionAt3: number;
  precisionAt5: number;
  ndcgAt3: number;
  ndcgAt5: number;
}

export const WEIGHT_CONFIGS_TO_COMPARE: Array<{ name: string; weights: MatchingWeights }> = [
  {
    name: 'default_35_20_15_15_10_5',
    weights: DEFAULT_MATCHING_WEIGHTS,
  },
  {
    name: 'skill_heavy_60_15_10_5_5_5',
    weights: {
      skillCoverage: 60,
      experienceRelevance: 15,
      reputation: 10,
      availability: 5,
      budgetCompatibility: 5,
      deliveryHistory: 5,
    },
  },
  {
    name: 'reputation_skewed_5_15_50_10_10_10',
    weights: {
      skillCoverage: 5,
      experienceRelevance: 15,
      reputation: 50,
      availability: 10,
      budgetCompatibility: 10,
      deliveryHistory: 10,
    },
  },
];

export function evaluateWeightConfigs(
  dataset: ReadonlyArray<LabelledProjectCase> = SYNTHETIC_MATCHING_DATASET,
  configs: ReadonlyArray<{ name: string; weights: MatchingWeights }> = WEIGHT_CONFIGS_TO_COMPARE,
): WeightConfigEvaluation[] {
  return configs.map(({ name, weights }) => {
    let p3Sum = 0;
    let p5Sum = 0;
    let n3Sum = 0;
    let n5Sum = 0;

    for (const item of dataset) {
      const ranked = rankFreelancersForProject(item.project, item.candidates, weights).map(
        (r) => r.freelancer.userId,
      );
      p3Sum += precisionAtK(ranked, item.relevanceGrades, 3);
      p5Sum += precisionAtK(ranked, item.relevanceGrades, 5);
      n3Sum += ndcgAtK(ranked, item.relevanceGrades, 3);
      n5Sum += ndcgAtK(ranked, item.relevanceGrades, 5);
    }

    const n = dataset.length || 1;
    const round = (x: number) => Number((x / n).toFixed(4));

    return {
      name,
      weights,
      precisionAt3: round(p3Sum),
      precisionAt5: round(p5Sum),
      ndcgAt3: round(n3Sum),
      ndcgAt5: round(n5Sum),
    };
  });
}

if (require.main === module) {
  const results = evaluateWeightConfigs();
  process.stdout.write('\nSkillBridge matching evaluation (5 synthetic projects)\n');
  // eslint-disable-next-line no-console -- This CLI prints a comparison table for the terminal.
  console.table(
    results.map((r) => ({
      Config: r.name,
      'Precision@3': r.precisionAt3,
      'Precision@5': r.precisionAt5,
      'NDCG@3': r.ndcgAt3,
      'NDCG@5': r.ndcgAt5,
    })),
  );
  process.stdout.write('Synthetic labels measure agreement with the scoring rules. Real hiring outcomes may differ.\n');
}
