import { SKILL_GROUPS, skillLabel } from '../../constants/skills';
import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Calendar, IndianRupee, Lock, Pencil, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Project } from '../../api/types';
import { formatPaiseToInr } from '../../utils/money';
import { Badge } from '../ui/Badge';
import { ErrorState } from '../ui/ErrorState';

interface ProjectOverviewCardProps {
  project: Project;
  isOwner: boolean;
}

export function ProjectOverviewCard({
  project,
  isOwner,
}: ProjectOverviewCardProps): React.ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const closeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.PATCH('/projects/{id}/close', {
        params: { path: { id: project._id } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project', project._id] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
      ]);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.DELETE('/projects/{id}', {
        params: { path: { id: project._id } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate('/projects', { replace: true });
    },
  });

  const actionError = closeMutation.error ?? deleteMutation.error;

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={project.status === 'open' ? 'emerald' : 'indigo'}>
              {project.status}
            </Badge>
            <Badge tone="indigo">{SKILL_GROUPS[project.category].label}</Badge>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{project.title}</h1>
        </div>

        {isOwner && project.status === 'open' && (
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/projects/${project._id}/edit`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </Link>
            <button
              type="button"
              disabled={closeMutation.isPending}
              onClick={() => closeMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              {closeMutation.isPending ? 'Closing...' : 'Close project'}
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        )}
      </div>

      {actionError !== null && <ErrorState title="Project action failed" error={actionError} />}

      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
        {project.description}
      </p>

      <div className="flex flex-wrap gap-1.5">
        {project.requiredSkills.map((skill) => (
          <Badge key={skill}>{skillLabel(skill)}</Badge>
        ))}
      </div>

      <div className="grid gap-4 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-3">
        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Budget Range
          </span>
          <p className="mt-1 flex items-center gap-1 font-semibold text-slate-900">
            <IndianRupee className="h-4 w-4 text-slate-400" aria-hidden="true" />
            {formatPaiseToInr(project.budgetMinPaise)} – {formatPaiseToInr(project.budgetMaxPaise)}
          </p>
        </div>

        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Target Deadline
          </span>
          <p className="mt-1 flex items-center gap-1 font-semibold text-slate-900">
            <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
            {new Date(project.deadline).toLocaleDateString()}
          </p>
        </div>

        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Posted On
          </span>
          <p className="mt-1 font-semibold text-slate-900">
            {new Date(project.createdAt).toLocaleDateString()}
          </p>
        </div>
      </div>
    </section>
  );
}
