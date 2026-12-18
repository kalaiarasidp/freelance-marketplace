/**
 * In-memory LRU cache for hot project listing & search queries (`GET /api/projects`).
 *
 * Invalidated on every project mutation (create, edit, close, softDelete, contract
 * proposal acceptance, contract completion) and protected with a 30s safety TTL.
 */
import { LRUCache } from 'lru-cache';
import type { ProjectListResult } from './project.service';
import type { ListProjectsQuery } from './project.validation';

export interface ProjectListCacheStats {
  enabled: boolean;
  size: number;
  max: number;
  ttlMs: number;
  hits: number;
  misses: number;
  invalidations: number;
}

const MAX_ENTRIES = 500;
const TTL_MS = 30_000;

const cache = new LRUCache<string, ProjectListResult>({
  max: MAX_ENTRIES,
  ttl: TTL_MS,
});

let cacheEnabled = true;
let hits = 0;
let misses = 0;
let invalidations = 0;

export function buildProjectListCacheKey(query: ListProjectsQuery): string {
  const skills = query.skills ? [...query.skills].sort().join(',') : '';
  return JSON.stringify([
    query.status,
    query.q ?? '',
    query.category ?? '',
    skills,
    query.minBudgetPaise ?? '',
    query.maxBudgetPaise ?? '',
    query.deadlineBefore ? query.deadlineBefore.toISOString() : '',
    query.deadlineAfter ? query.deadlineAfter.toISOString() : '',
    query.sort,
    query.limit,
    query.cursor ?? '',
  ]);
}

export const projectListCache = {
  isEnabled(): boolean {
    return cacheEnabled;
  },

  setEnabled(enabled: boolean): void {
    cacheEnabled = enabled;
    if (!enabled) {
      cache.clear();
    }
  },

  get(key: string): ProjectListResult | undefined {
    if (!cacheEnabled) {
      return undefined;
    }
    const entry = cache.get(key);
    if (entry !== undefined) {
      hits += 1;
      return entry;
    }
    misses += 1;
    return undefined;
  },

  set(key: string, value: ProjectListResult): void {
    if (!cacheEnabled) {
      return;
    }
    cache.set(key, value);
  },

  invalidate(): void {
    cache.clear();
    invalidations += 1;
  },

  resetStats(): void {
    hits = 0;
    misses = 0;
    invalidations = 0;
  },

  getStats(): ProjectListCacheStats {
    return {
      enabled: cacheEnabled,
      size: cache.size,
      max: MAX_ENTRIES,
      ttlMs: TTL_MS,
      hits,
      misses,
      invalidations,
    };
  },
};
