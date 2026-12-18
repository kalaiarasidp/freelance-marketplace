import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, FolderKanban, Pencil, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import type { Project } from '../api/types';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { CardSkeletonList } from '../components/ui/LoadingState';
import { formatPaiseToInr } from '../utils/money';

type StatusTab = 'all' | Project['status'];

const STATUS_TABS: ReadonlyArray<{ id: StatusTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'closed', label: 'Closed' },
];

const STATUS_TONE: Record<Project['status'], 'emerald' | 'indigo' | 'amber' | 'neutral'> = {
  open: 'emerald',
  in_progress: 'indigo',
  completed: 'amber',
  closed: 'neutral',
};

export function MyProjectsPage(): React.ReactElement {
  const [statusTab, setStatusTab] = useState<StatusTab>('all');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['my-projects'],
    queryFn: async () => {
      const res = await apiClient.GET('/projects/mine');
      return unwrapApiResponse(res);
    },
  });

  const allProjects = data?.data.projects ?? [];
  const filtered =
    statusTab === 'all' ? allProjects : allProjects.filter((p) => p.status === statusTab);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Projects</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage open engagements, edit specifications, inspect matches, and review proposals.
          </p>
        </div>

        <Link
          to="/projects/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Post Project
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {STATUS_TABS.map((tab) => {
          const active = statusTab === tab.id;
          const count =
            tab.id === 'all'
              ? allProjects.length
              : allProjects.filter((p) => p.status === tab.id).length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <CardSkeletonList count={3} />
      ) : isError ? (
        <ErrorState
          title="Could not load your projects"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" aria-hidden="true" />}
          title={statusTab === 'all' ? 'No projects posted yet' : `No ${statusTab} projects`}
          description="Create a project to start receiving freelancer proposals and match scores."
          action={
            <Link
              to="/projects/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Post your first project
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((project) => (
            <div
              key={project._id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/projects/${project._id}`}
                    className="text-base font-semibold text-slate-900 hover:text-indigo-700"
                  >
                    {project.title}
                  </Link>
                  <Badge tone={STATUS_TONE[project.status]}>{project.status}</Badge>
                  <Badge tone="indigo">{project.category}</Badge>
                </div>
                <p className="line-clamp-1 text-sm text-slate-600">{project.description}</p>
                <p className="text-xs text-slate-500">
                  {formatPaiseToInr(project.budgetMinPaise)} –{' '}
                  {formatPaiseToInr(project.budgetMaxPaise)} · Due{' '}
                  {new Date(project.deadline).toLocaleDateString()}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {project.status === 'open' && (
                  <Link
                    to={`/projects/${project._id}/edit`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </Link>
                )}
                <Link
                  to={`/projects/${project._id}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Proposals & Matches
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
