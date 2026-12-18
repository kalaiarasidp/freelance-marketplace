import React, { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, RotateCcw, Upload } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Contract, Milestone } from '../../api/types';
import { formatPaiseToInr } from '../../utils/money';
import { Badge } from '../ui/Badge';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';

const MILESTONE_TONE: Record<Milestone['status'], 'neutral' | 'indigo' | 'amber' | 'emerald'> = {
  pending: 'neutral',
  submitted: 'indigo',
  revision_requested: 'amber',
  approved: 'emerald',
};

const submitDeliverableSchema = z.object({
  deliverableUrl: z
    .string()
    .url('Enter a valid URL')
    .refine((u) => u.startsWith('http://') || u.startsWith('https://'), 'Must use http or https'),
  deliverableNotes: z.string().trim().max(2000).optional(),
});

const revisionSchema = z.object({
  reason: z.string().trim().min(5, 'Revision reason must be at least 5 characters').max(1000),
});

interface MilestoneCardProps {
  milestone: Milestone;
  contractStatus: Contract['status'];
  isClientOwner: boolean;
  isAssignedFreelancer: boolean;
}

export function MilestoneCard({
  milestone,
  contractStatus,
  isClientOwner,
  isAssignedFreelancer,
}: MilestoneCardProps): React.ReactElement {
  const queryClient = useQueryClient();
  const [showSubmitForm, setShowSubmitForm] = useState(false);
  const [showRevisionForm, setShowRevisionForm] = useState(false);

  const deliverableForm = useForm<z.infer<typeof submitDeliverableSchema>>({
    resolver: zodResolver(submitDeliverableSchema),
    defaultValues: {
      deliverableUrl: milestone.deliverableUrl ?? '',
      deliverableNotes: milestone.deliverableNotes ?? '',
    },
  });

  const revisionForm = useForm<z.infer<typeof revisionSchema>>({
    resolver: zodResolver(revisionSchema),
    defaultValues: { reason: '' },
  });

  const invalidateMilestones = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['contract-milestones', milestone.contractId] }),
      queryClient.invalidateQueries({ queryKey: ['payments'] }),
    ]);
  };

  const submitMutation = useMutation({
    mutationFn: async (values: z.infer<typeof submitDeliverableSchema>) => {
      const res = await apiClient.PATCH('/milestones/{id}/submit', {
        params: { path: { id: milestone._id } },
        body: {
          deliverableUrl: values.deliverableUrl,
          deliverableNotes: values.deliverableNotes || undefined,
        },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      setShowSubmitForm(false);
      await invalidateMilestones();
    },
  });

  const approveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.PATCH('/milestones/{id}/approve', {
        params: { path: { id: milestone._id } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: invalidateMilestones,
  });

  const revisionMutation = useMutation({
    mutationFn: async (values: z.infer<typeof revisionSchema>) => {
      const res = await apiClient.PATCH('/milestones/{id}/request-revision', {
        params: { path: { id: milestone._id } },
        body: { reason: values.reason },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      setShowRevisionForm(false);
      revisionForm.reset();
      await invalidateMilestones();
    },
  });

  const contractActive = contractStatus === 'active';
  const canFreelancerSubmit =
    contractActive &&
    isAssignedFreelancer &&
    (milestone.status === 'pending' || milestone.status === 'revision_requested');
  const canClientReview = contractActive && isClientOwner && milestone.status === 'submitted';

  const mutationError = submitMutation.error ?? approveMutation.error ?? revisionMutation.error;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-400">#{milestone.order}</span>
            <h3 className="text-base font-semibold text-slate-900">{milestone.title}</h3>
            <Badge tone={MILESTONE_TONE[milestone.status]}>
              {milestone.status.replace('_', ' ')}
            </Badge>
          </div>
          <p className="text-sm text-slate-600">{milestone.description}</p>
        </div>

        <span className="text-base font-bold text-slate-900">
          {formatPaiseToInr(milestone.amountPaise)}
        </span>
      </div>

      {milestone.deliverableUrl && (
        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          <div className="flex items-center gap-1.5 font-medium text-slate-800">
            <span>Deliverable:</span>
            <a
              href={milestone.deliverableUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-w-0 items-center gap-1 break-all text-indigo-600 hover:underline"
            >
              {milestone.deliverableUrl}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
          {milestone.deliverableNotes && (
            <p className="mt-1 text-slate-600">{milestone.deliverableNotes}</p>
          )}
        </div>
      )}

      {milestone.revisionReason && milestone.status === 'revision_requested' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <span className="font-semibold">Revision requested:</span> {milestone.revisionReason}
        </div>
      )}

      {mutationError !== null && (
        <ErrorState title="Milestone action failed" error={mutationError} />
      )}

      {(canFreelancerSubmit || canClientReview) && (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {canFreelancerSubmit && (
            <button
              type="button"
              onClick={() => setShowSubmitForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {showSubmitForm ? 'Hide deliverable form' : 'Submit deliverable'}
            </button>
          )}

          {canClientReview && (
            <>
              <button
                type="button"
                disabled={approveMutation.isPending || revisionMutation.isPending}
                onClick={() => approveMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {approveMutation.isPending ? 'Approving...' : 'Approve milestone'}
              </button>

              <button
                type="button"
                disabled={approveMutation.isPending || revisionMutation.isPending}
                onClick={() => setShowRevisionForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Request revision
              </button>
            </>
          )}
        </div>
      )}

      {showSubmitForm && canFreelancerSubmit && (
        <form
          onSubmit={(e) =>
            void deliverableForm.handleSubmit((v) => submitMutation.mutate(v))(e)
          }
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
        >
          <FormField
            id={`deliv-url-${milestone._id}`}
            label="Deliverable URL"
            error={deliverableForm.formState.errors.deliverableUrl?.message}
          >
            <input
              id={`deliv-url-${milestone._id}`}
              type="url"
              placeholder="https://example.com/your-work"
              {...deliverableForm.register('deliverableUrl')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </FormField>

          <FormField
            id={`deliv-notes-${milestone._id}`}
            label="Delivery notes (optional)"
            error={deliverableForm.formState.errors.deliverableNotes?.message}
          >
            <textarea
              id={`deliv-notes-${milestone._id}`}
              rows={2}
              placeholder="What did you finish? Include any details the client needs to review your work."
              {...deliverableForm.register('deliverableNotes')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </FormField>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitMutation.isPending ? 'Submitting...' : 'Send for approval'}
            </button>
          </div>
        </form>
      )}

      {showRevisionForm && canClientReview && (
        <form
          onSubmit={(e) =>
            void revisionForm.handleSubmit((v) => revisionMutation.mutate(v))(e)
          }
          className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4"
        >
          <FormField
            id={`rev-reason-${milestone._id}`}
            label="Revision reason"
            error={revisionForm.formState.errors.reason?.message}
          >
            <textarea
              id={`rev-reason-${milestone._id}`}
              rows={2}
              placeholder="Specify what changes or tests are needed before approval..."
              {...revisionForm.register('reason')}
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm"
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRevisionForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={revisionMutation.isPending}
              className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {revisionMutation.isPending ? 'Requesting...' : 'Send revision request'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
