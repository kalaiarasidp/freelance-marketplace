/**
 * Matching module tests:
 * - Pure scoring unit tests (0-1 factor bounds, Bayesian rating, custom weights, tie-breaking)
 * - Pure feasibility edge-case tests (feasible, at_risk, unrealistic, deadline/capacity/budget)
 * - Offline IR metrics & evaluation unit tests (Precision@K, NDCG@K)
 * - HTTP integration tests for GET /api/projects/:projectId/recommended-freelancers
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { RefreshToken } from '../auth/refreshToken.model';
import { Profile } from '../profiles/profile.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import {
  evaluateWeightConfigs,
  ndcgAtK,
  precisionAtK,
} from './matching.eval';
import { assessFeasibility, estimateProjectEffortHours } from './matching.feasibility';
import {
  computeBayesianRating,
  MatchingFreelancerInput,
  MatchingProjectInput,
  rankFreelancersForProject,
  scoreFreelancerForProject,
} from './matching.scoring';

const NOW = new Date('2026-11-26T00:00:00.000Z');
const IN_14_DAYS = new Date(NOW.getTime() + 14 * 86_400_000);
const IN_30_DAYS = new Date(NOW.getTime() + 30 * 86_400_000);

describe('Pure scoring engine (no DB)', () => {
  const project: MatchingProjectInput = {
    id: 'p1',
    requiredSkills: ['typescript', 'react', 'nodejs'],
    budgetMinPaise: 5_000_000,
    budgetMaxPaise: 10_000_000,
    deadline: IN_30_DAYS,
    estimatedEffortHours: 40,
  };

  it('computes normalized 0-1 factors, Bayesian rating, and human-readable explanation', () => {
    const perfect: MatchingFreelancerInput = {
      userId: 'u-perfect',
      skills: ['typescript', 'react', 'nodejs', 'mongodb'],
      ratePaise: 200_000,
      availability: 'available',
      weeklyCapacityHours: 40,
      activeWorkloadHours: 0,
      completedContractsCount: 15,
      avgRating: 4.9,
      reviewCount: 20,
    };

    const res = scoreFreelancerForProject(project, perfect);
    expect(res.score).toBeGreaterThan(0.9);
    expect(res.score).toBeLessThanOrEqual(1);
    for (const val of Object.values(res.factorBreakdown)) {
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(1);
    }
    expect(res.matchedSkills).toEqual(['typescript', 'react', 'nodejs']);
    expect(res.missingSkills).toEqual([]);
    expect(res.explanation).toContain('Matched 3/3 skills');
    expect(res.explanation).toContain('rate within estimated budget');
  });

  it('uses Bayesian adjustment so 5.0 from 1 review ranks below 4.9 from 20 reviews', () => {
    const oneReview = computeBayesianRating(5.0, 1);
    const twentyReviews = computeBayesianRating(4.9, 20);
    expect(twentyReviews).toBeGreaterThan(oneReview);

    const newcomer = computeBayesianRating(0, 0);
    expect(newcomer).toBeCloseTo(3.8, 4);
  });

  it('supports configurable weights and breaks identical scores deterministically by userId', () => {
    const base: Omit<MatchingFreelancerInput, 'userId'> = {
      skills: ['typescript', 'react'],
      ratePaise: 150_000,
      availability: 'available',
      weeklyCapacityHours: 30,
      activeWorkloadHours: 10,
      completedContractsCount: 5,
      avgRating: 4.5,
      reviewCount: 5,
    };

    const ranked = rankFreelancersForProject(project, [
      { ...base, userId: 'user-c' },
      { ...base, userId: 'user-a' },
      { ...base, userId: 'user-b' },
    ]);

    expect(ranked.map((r) => r.freelancer.userId)).toEqual(['user-a', 'user-b', 'user-c']);

    const customScored = scoreFreelancerForProject(
      project,
      { ...base, userId: 'user-a' },
      {
        skillCoverage: 100,
        experienceRelevance: 0,
        reputation: 0,
        availability: 0,
        budgetCompatibility: 0,
        deliveryHistory: 0,
      },
    );
    expect(customScored.score).toBeCloseTo(2 / 3, 4);
  });
});

describe('Pure feasibility engine — edge cases', () => {
  const baseProject = {
    requiredSkills: ['typescript', 'nodejs'] as const,
    budgetMinPaise: 3_000_000,
    budgetMaxPaise: 6_000_000,
    deadline: IN_14_DAYS,
    estimatedEffortHours: 40,
  };

  it('estimates effort deterministically from skills and budget when omitted', () => {
    const effort = estimateProjectEffortHours({
      requiredSkills: ['typescript', 'react', 'nodejs'],
      budgetMinPaise: 2_000_000,
      budgetMaxPaise: 5_000_000,
      deadline: IN_14_DAYS,
    });
    // 12 base + 3*8 skills + min(120, round(50*2)) = 12 + 24 + 100 = 136
    expect(effort).toBe(136);
  });

  it('classifies feasible when capacity and budget comfortably cover effort', () => {
    const res = assessFeasibility(
      baseProject,
      {
        ratePaise: 100_000, // 40h * 100k = 4M <= 6M max
        availability: 'available',
        weeklyCapacityHours: 40,
        activeWorkloadHours: 10, // 30h/wk * 2 wks = 60h available for 40h effort
      },
      NOW,
    );
    expect(res.status).toBe('feasible');
    expect(res.availableHoursBeforeDeadline).toBe(60);
    expect(res.estimatedCostPaise).toBe(4_000_000);
  });

  it('classifies at_risk on busy availability, tight schedule, or moderate budget overrun', () => {
    const tight = assessFeasibility(
      baseProject,
      {
        ratePaise: 100_000,
        availability: 'available',
        weeklyCapacityHours: 40,
        activeWorkloadHours: 18, // 22h/wk * 2 wks = 44h -> 40/44 = 90.9% (>85%)
      },
      NOW,
    );
    expect(tight.status).toBe('at_risk');
    expect(tight.suggestions).toContain('extend_deadline');
    expect(tight.suggestions).toContain('split_into_milestones');

    const slightOverBudget = assessFeasibility(
      baseProject,
      {
        ratePaise: 180_000, // 40h * 180k = 7.2M vs 6M max (1.2x)
        availability: 'available',
        weeklyCapacityHours: 40,
        activeWorkloadHours: 0,
      },
      NOW,
    );
    expect(slightOverBudget.status).toBe('at_risk');
    expect(slightOverBudget.suggestions).toContain('reduce_scope');
  });

  it('classifies unrealistic on unavailable, passed deadline, zero free hours, or extreme budget/schedule deficit', () => {
    expect(
      assessFeasibility(
        baseProject,
        {
          ratePaise: 100_000,
          availability: 'unavailable',
          weeklyCapacityHours: 40,
          activeWorkloadHours: 0,
        },
        NOW,
      ).status,
    ).toBe('unrealistic');

    expect(
      assessFeasibility(
        { ...baseProject, deadline: new Date(NOW.getTime() - 86_400_000) },
        {
          ratePaise: 100_000,
          availability: 'available',
          weeklyCapacityHours: 40,
          activeWorkloadHours: 0,
        },
        NOW,
      ).status,
    ).toBe('unrealistic');

    expect(
      assessFeasibility(
        baseProject,
        {
          ratePaise: 100_000,
          availability: 'available',
          weeklyCapacityHours: 30,
          activeWorkloadHours: 30, // 0 free hours
        },
        NOW,
      ).status,
    ).toBe('unrealistic');

    const severeBudget = assessFeasibility(
      baseProject,
      {
        ratePaise: 300_000, // 40 * 300k = 12M (2x max budget)
        availability: 'available',
        weeklyCapacityHours: 40,
        activeWorkloadHours: 0,
      },
      NOW,
    );
    expect(severeBudget.status).toBe('unrealistic');
    expect(severeBudget.suggestions).toContain('reduce_scope');
  });
});

describe('Evaluation metrics & synthetic dataset comparison', () => {
  it('computes Precision@K and NDCG@K accurately and compares weight configs', () => {
    const grades = { a: 3, b: 2, c: 0, d: 1 };
    expect(precisionAtK(['a', 'c', 'b', 'd'], grades, 2)).toBe(0.5);
    expect(ndcgAtK(['a', 'b', 'd', 'c'], grades, 4)).toBeCloseTo(1, 6);
    expect(ndcgAtK(['c'], grades, 3)).toBe(0);

    const results = evaluateWeightConfigs();
    expect(results).toHaveLength(3);
    const defaultCfg = results.find((r) => r.name === 'default_35_20_15_15_10_5')!;
    const skewedCfg = results.find((r) => r.name === 'reputation_skewed_5_15_50_10_10_10')!;
    expect(defaultCfg.ndcgAt3).toBeGreaterThan(skewedCfg.ndcgAt3);
  });
});

describe('GET /api/projects/:projectId/recommended-freelancers (HTTP integration)', () => {
  let replset: MongoMemoryReplSet;
  let request: ReturnType<typeof supertest>;

  beforeAll(async () => {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replset.getUri());
    await Promise.all([
      User.init(),
      RefreshToken.init(),
      Profile.init(),
      Project.init(),
    ]);
    request = supertest(createApp({ authRateLimitMax: 100 }));
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await replset.stop();
  });

  afterEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key]!.deleteMany({});
    }
  });

  it('enforces owning-client-only authorization and returns paginated scores, explanations & feasibility', async () => {
    const ownerReg = await request.post('/api/auth/register').send({
      name: 'Project Owner',
      email: 'match-owner@example.com',
      password: 'Password123',
      role: 'client',
    });
    const otherClientReg = await request.post('/api/auth/register').send({
      name: 'Other Client',
      email: 'match-other@example.com',
      password: 'Password123',
      role: 'client',
    });
    const fl1Reg = await request.post('/api/auth/register').send({
      name: 'Strong Match',
      email: 'match-fl1@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    const fl2Reg = await request.post('/api/auth/register').send({
      name: 'Weak Match',
      email: 'match-fl2@example.com',
      password: 'Password123',
      role: 'freelancer',
    });

    const owner = ownerReg.body.data as { accessToken: string; user: { _id: string } };
    const otherClient = otherClientReg.body.data as { accessToken: string };
    const fl1 = fl1Reg.body.data as { accessToken: string; user: { _id: string } };
    const fl2 = fl2Reg.body.data as { accessToken: string; user: { _id: string } };

    await request
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${fl1.accessToken}`)
      .send({
        skills: ['typescript', 'nodejs', 'mongodb'],
        ratePaise: 80_000,
        availability: 'available',
        weeklyCapacityHours: 40,
        portfolioLinks: ['https://github.com/fl1'],
      });

    await request
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${fl2.accessToken}`)
      .send({
        skills: ['figma'],
        ratePaise: 300_000,
        availability: 'busy',
        weeklyCapacityHours: 20,
        portfolioLinks: [],
      });

    const projRes = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'TypeScript MongoDB API',
        description: 'Build a TypeScript + Node.js + MongoDB backend service.',
        requiredSkills: ['typescript', 'nodejs', 'mongodb'],
        category: 'backend-api',
        budgetMinPaise: 8_000_000,
        budgetMaxPaise: 15_000_000,
        deadline: new Date(Date.now() + 45 * 86_400_000).toISOString(),
      });
    const projectId = (projRes.body.data.project as { _id: string })._id;

    // Unauthenticated -> 401
    expect(
      (await request.get(`/api/projects/${projectId}/recommended-freelancers`)).status,
    ).toBe(401);

    // Freelancer -> 403
    expect(
      (
        await request
          .get(`/api/projects/${projectId}/recommended-freelancers`)
          .set('Authorization', `Bearer ${fl1.accessToken}`)
      ).status,
    ).toBe(403);

    // Non-owner client -> 403
    expect(
      (
        await request
          .get(`/api/projects/${projectId}/recommended-freelancers`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
      ).status,
    ).toBe(403);

    // Owner client -> 200 paginated with explanation & feasibility
    const page1 = await request
      .get(`/api/projects/${projectId}/recommended-freelancers?page=1&limit=1`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    expect(page1.status).toBe(200);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
      hasNext: true,
      hasPrev: false,
    });

    const topItem = page1.body.data[0] as {
      freelancer: { userId: string; name: string };
      match: {
        score: number;
        factorBreakdown: Record<string, number>;
        explanation: string;
      };
      feasibility: {
        status: string;
        reasons: string[];
        suggestions: string[];
        assumptions: string[];
      };
    };

    expect(topItem.freelancer.userId).toBe(fl1.user._id);
    expect(topItem.freelancer.name).toBe('Strong Match');
    expect(topItem.match.score).toBeGreaterThan(0.7);
    expect(topItem.match.factorBreakdown['skillCoverage']).toBe(1);
    expect(typeof topItem.match.explanation).toBe('string');
    expect(topItem.feasibility.status).toBe('feasible');
    expect(Array.isArray(topItem.feasibility.reasons)).toBe(true);
    expect(Array.isArray(topItem.feasibility.assumptions)).toBe(true);
  });
});
