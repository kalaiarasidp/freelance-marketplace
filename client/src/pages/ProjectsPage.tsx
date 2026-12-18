import React, { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FolderSearch, Loader2, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import { ProjectCard } from '../components/projects/ProjectCard';
import {
  ProjectFiltersBar,
  type ProjectFiltersState,
} from '../components/projects/ProjectFiltersBar';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { CardSkeletonList } from '../components/ui/LoadingState';
import { useAuth } from '../context/AuthContext';

const INITIAL_FILTERS: ProjectFiltersState = {
  q: '',
  category: '',
  skills: [],
  minBudgetInr: '',
  maxBudgetInr: '',
  deadlineBefore: '',
  sort: 'newest',
};

export function ProjectsPage(): React.ReactElement {
  const { user } = useAuth();
  const [filters, setFilters] = useState<ProjectFiltersState>(INITIAL_FILTERS);

  const queryResult = useInfiniteQuery({
    queryKey: ['projects', filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const minPaise = filters.minBudgetInr
        ? Math.round(Number(filters.minBudgetInr) * 100)
        : undefined;
      const maxPaise = filters.maxBudgetInr
        ? Math.round(Number(filters.maxBudgetInr) * 100)
        : undefined;

      const res = await apiClient.GET('/projects', {
        params: {
          query: {
            q: filters.q || undefined,
            category: filters.category || undefined,
            skills: filters.skills.length > 0 ? filters.skills.join(',') : undefined,
            minBudgetPaise: minPaise,
            maxBudgetPaise: maxPaise,
            deadlineBefore: filters.deadlineBefore
              ? new Date(`${filters.deadlineBefore}T23:59:59.000Z`).toISOString()
              : undefined,
            sort: filters.sort,
            limit: 12,
            cursor: pageParam,
          },
        },
      });
      return unwrapApiResponse(res);
    },
    getNextPageParam: (lastPage) =>
      lastPage.pagination.hasNext ? (lastPage.pagination.nextCursor ?? undefined) : undefined,
  });

  const projects = queryResult.data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Explore open projects</h1>
          <p className="mt-1 text-sm text-slate-600">
            Find work that fits your skills, budget and schedule.
          </p>
        </div>

        {user?.role === 'client' && (
          <Link
            to="/projects/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Post Project
          </Link>
        )}
      </div>

      <ProjectFiltersBar
        filters={filters}
        onChange={setFilters}
        onReset={() => setFilters(INITIAL_FILTERS)}
      />

      {queryResult.isLoading ? (
        <CardSkeletonList count={4} />
      ) : queryResult.isError ? (
        <ErrorState
          title="Could not load projects"
          error={queryResult.error}
          onRetry={() => void queryResult.refetch()}
        />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderSearch className="h-6 w-6" aria-hidden="true" />}
          title="No matching projects found"
          description="Try broadening your skills, budget range, or keyword search."
          action={
            <button
              type="button"
              onClick={() => setFilters(INITIAL_FILTERS)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset filters
            </button>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Showing {projects.length} open projects</span>
            {queryResult.isFetching && !queryResult.isFetchingNextPage && (
              <span className="font-medium text-indigo-600">Refreshing...</span>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {projects.map((project) => (
              <ProjectCard key={project._id} project={project} />
            ))}
          </div>

          {queryResult.hasNextPage && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={queryResult.isFetchingNextPage}
                onClick={() => void queryResult.fetchNextPage()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
              >
                {queryResult.isFetchingNextPage && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {queryResult.isFetchingNextPage ? 'Loading more...' : 'Load more projects'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
