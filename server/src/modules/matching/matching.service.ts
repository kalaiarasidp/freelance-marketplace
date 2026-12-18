/**
 * Matching service — checks owning-client authorization, loads candidates,
 * and delegates all scoring and feasibility calculations to pure functions.
 * No caching is applied.
 */
import { JwtPayload } from '../../types';
import { assertOwnership } from '../../utils/ownership';
import { profileService } from '../profiles/profile.service';
import { projectService } from '../projects/project.service';
import { assessFeasibility, FeasibilityResult } from './matching.feasibility';
import {
  DEFAULT_MATCHING_WEIGHTS,
  FreelancerScoreResult,
  MatchingFreelancerInput,
  rankFreelancersForProject,
} from './matching.scoring';
import { RecommendedFreelancersQuery } from './matching.validation';

export interface RecommendedFreelancerItem {
  freelancer: MatchingFreelancerInput;
  match: FreelancerScoreResult;
  feasibility: FeasibilityResult;
}

export interface RecommendedFreelancersResult {
  items: RecommendedFreelancerItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export const matchingService = {
  async getRecommendedFreelancers(
    projectId: string,
    actor: JwtPayload,
    query: RecommendedFreelancersQuery,
  ): Promise<RecommendedFreelancersResult> {
    const project = await projectService.getById(projectId);

    assertOwnership(project.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can view recommended freelancers for this project',
    });

    const candidates = await profileService.listFreelancerCandidatesForMatching();

    const projectInput = {
      id: project._id.toString(),
      requiredSkills: project.requiredSkills,
      budgetMinPaise: project.budgetMinPaise,
      budgetMaxPaise: project.budgetMaxPaise,
      deadline: project.deadline,
    };

    const ranked = rankFreelancersForProject(
      projectInput,
      candidates,
      DEFAULT_MATCHING_WEIGHTS,
    );

    const total = ranked.length;
    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    const offset = (query.page - 1) * query.limit;
    const pageSlice = ranked.slice(offset, offset + query.limit);

    const now = new Date();
    const items: RecommendedFreelancerItem[] = pageSlice.map(({ freelancer, match }) => ({
      freelancer,
      match,
      feasibility: assessFeasibility(projectInput, freelancer, now),
    }));

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext: offset + pageSlice.length < total,
        hasPrev: query.page > 1 && total > 0,
      },
    };
  },
};
