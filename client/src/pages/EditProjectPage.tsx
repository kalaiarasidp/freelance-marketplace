import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import { ProjectApiPayload, ProjectForm } from '../components/projects/ProjectForm';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { useAuth } from '../context/AuthContext';

export function EditProjectPage(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['project', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiClient.GET('/projects/{id}', {
        params: { path: { id: id! } },
      });
      return unwrapApiResponse(res);
    },
  });

  const mutation = useMutation({
    mutationFn: async (payload: ProjectApiPayload) => {
      const res = await apiClient.PATCH('/projects/{id}', {
        params: { path: { id: id! } },
        body: payload,
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project', id] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['my-projects'] }),
      ]);
      navigate(`/projects/${id!}`);
    },
  });

  if (isLoading) {
    return <LoadingState message="Loading project for editing..." />;
  }

  if (isError || !data) {
    return (
      <ErrorState
        title="Could not load project"
        error={error}
        onRetry={() => void refetch()}
      />
    );
  }

  const project = data.data.project;

  if (user?._id !== project.clientId) {
    return (
      <ErrorState
        title="403 — Not Project Owner"
        message="Only the owning client can edit this project."
        action={
          <Link
            to={`/projects/${project._id}`}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            Back to project
          </Link>
        }
      />
    );
  }

  if (project.status !== 'open') {
    return (
      <ErrorState
        title="Editing Locked"
        message={`Projects in "${project.status}" status cannot be edited once closed or contracted.`}
        action={
          <Link
            to={`/projects/${project._id}`}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            View project
          </Link>
        }
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to={`/projects/${project._id}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to project
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-slate-900">Edit Project</h1>
        <p className="mt-1 text-sm text-slate-600">
          Updates are blocked automatically if a contract already exists.
        </p>
      </div>

      <ProjectForm
        initialValues={{
          title: project.title,
          description: project.description,
          category: project.category,
          requiredSkills: project.requiredSkills,
          budgetMinInr: Math.round(project.budgetMinPaise / 100),
          budgetMaxInr: Math.round(project.budgetMaxPaise / 100),
          deadlineDate: project.deadline.slice(0, 10),
        }}
        submitLabel="Save changes"
        submittingLabel="Saving..."
        isSubmitting={mutation.isPending}
        error={mutation.error}
        onCancel={() => navigate(`/projects/${project._id}`)}
        onSubmitPayload={(payload) => mutation.mutate(payload)}
      />
    </div>
  );
}
