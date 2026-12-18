import React, { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, Download, Paperclip } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  API_BASE_URL,
  ApiClientError,
  apiClient,
  getAccessToken,
  unwrapApiResponse,
} from '../../api/client';
import type { Contract, Dispute } from '../../api/types';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';
import { LoadingState } from '../ui/LoadingState';

const openDisputeSchema = z.object({
  reason: z.string().trim().min(10, 'Reason must be at least 10 characters').max(2000),
});

const evidenceSchema = z.object({
  text: z.string().trim().min(5, 'Evidence notes must be at least 5 characters').max(5000),
});

const DISPUTE_TONE: Record<Dispute['status'], 'rose' | 'amber' | 'emerald'> = {
  open: 'rose',
  under_review: 'amber',
  resolved: 'emerald',
};

interface ContractDisputePanelProps {
  contractId: string;
  contractStatus: Contract['status'];
  isParty: boolean;
}

export function ContractDisputePanel({
  contractId,
  contractStatus,
  isParty,
}: ContractDisputePanelProps): React.ReactElement {
  const queryClient = useQueryClient();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);

  const disputesQuery = useQuery({
    queryKey: ['contract-disputes', contractId],
    queryFn: async () => {
      const res = await apiClient.GET('/contracts/{contractId}/disputes', {
        params: { path: { contractId } },
      });
      return unwrapApiResponse(res);
    },
  });

  const openForm = useForm<z.infer<typeof openDisputeSchema>>({
    resolver: zodResolver(openDisputeSchema),
    defaultValues: { reason: '' },
  });

  const evidenceForm = useForm<z.infer<typeof evidenceSchema>>({
    resolver: zodResolver(evidenceSchema),
    defaultValues: { text: '' },
  });

  const invalidateDisputes = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['contract-disputes', contractId] }),
      queryClient.invalidateQueries({ queryKey: ['contract', contractId] }),
      queryClient.invalidateQueries({ queryKey: ['my-contracts'] }),
      queryClient.invalidateQueries({ queryKey: ['payments'] }),
    ]);
  };

  const openMutation = useMutation({
    mutationFn: async (values: z.infer<typeof openDisputeSchema>) => {
      const res = await apiClient.POST('/contracts/{contractId}/disputes', {
        params: { path: { contractId } },
        body: values,
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      openForm.reset();
      await invalidateDisputes();
    },
  });

  const evidenceMutation = useMutation({
    mutationFn: async (params: { disputeId: string; text: string }) => {
      setUploadError(null);
      let uploadId: string | undefined;

      if (selectedFile) {
        const formData = new FormData();
        formData.append('purpose', 'dispute_evidence');
        formData.append('file', selectedFile);

        const uploadRes = await globalThis.fetch(`${API_BASE_URL}/contracts/${contractId}/uploads`, {
          method: 'POST',
          credentials: 'include',
          headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
          body: formData,
        });

        if (!uploadRes.ok) {
          const errJson = (await uploadRes.json().catch(() => ({}))) as {
            message?: string;
            code?: string;
            requestId?: string;
          };
          throw new ApiClientError({
            status: uploadRes.status,
            message: errJson.message ?? 'Evidence file upload failed',
            code: errJson.code,
            requestId: errJson.requestId,
          });
        }
        const uploadedJson = (await uploadRes.json()) as { data: { upload: { _id: string } } };
        uploadId = uploadedJson.data.upload._id;
      }

      const res = await apiClient.POST('/disputes/{id}/evidence', {
        params: { path: { id: params.disputeId } },
        body: { text: params.text, uploadId },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      evidenceForm.reset();
      setSelectedFile(null);
      await invalidateDisputes();
    },
    onError: (err) => {
      setUploadError(err);
    },
  });

  const downloadAttachment = async (uploadId: string): Promise<void> => {
    const res = await globalThis.fetch(`${API_BASE_URL}/uploads/${uploadId}/download`, {
      credentials: 'include',
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `evidence-${uploadId.slice(-6)}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const disputes = disputesQuery.data?.data.disputes ?? [];
  const activeDispute = disputes.find((d) => d.status !== 'resolved');
  const canOpenDispute = isParty && contractStatus === 'active' && !activeDispute;

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center gap-2">
        <AlertOctagon className="h-5 w-5 text-rose-600" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-slate-900">Disputes & Evidence</h2>
      </div>

      {canOpenDispute && (
        <form
          onSubmit={(e) => void openForm.handleSubmit((v) => openMutation.mutate(v))(e)}
          className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/50 p-4"
        >
          <h3 className="text-sm font-semibold text-rose-950">Open a Contract Dispute</h3>
          <p className="text-xs text-rose-800">
            Opening a dispute freezes normal milestone approvals and moves this contract to{' '}
            <code>disputed</code> for admin review.
          </p>

          {openMutation.isError && (
            <ErrorState title="Could not open dispute" error={openMutation.error} />
          )}

          <FormField
            id="dispute-reason"
            label="Dispute reason"
            error={openForm.formState.errors.reason?.message}
          >
            <textarea
              id="dispute-reason"
              rows={2}
              {...openForm.register('reason')}
              placeholder="Explain the disagreement clearly (minimum 10 characters)..."
              className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm"
            />
          </FormField>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={openMutation.isPending}
              className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {openMutation.isPending ? 'Opening...' : 'Open Dispute'}
            </button>
          </div>
        </form>
      )}

      {disputesQuery.isLoading ? (
        <LoadingState message="Loading contract disputes..." />
      ) : disputesQuery.isError ? (
        <ErrorState
          title="Could not load disputes"
          error={disputesQuery.error}
          onRetry={() => void disputesQuery.refetch()}
        />
      ) : disputes.length === 0 ? (
        <EmptyState
          title="No disputes on this contract"
          description="Either party on an active contract may open a dispute and submit evidence if needed."
        />
      ) : (
        <div className="space-y-4">
          {disputes.map((dispute) => (
            <div
              key={dispute._id}
              className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge tone={DISPUTE_TONE[dispute.status]}>
                    {dispute.status.replace('_', ' ')}
                  </Badge>
                  <span className="text-xs text-slate-500">
                    Opened by {dispute.openedByRole} ·{' '}
                    {new Date(dispute.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <span className="font-mono text-xs text-slate-400">#{dispute._id.slice(-8)}</span>
              </div>

              <p className="text-sm font-medium text-slate-900">{dispute.reason}</p>

              {dispute.status === 'resolved' && dispute.outcome && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                  <p className="font-semibold">
                    Resolution outcome: {dispute.outcome.replace(/_/g, ' ')}
                  </p>
                  {dispute.resolutionNotes && (
                    <p className="mt-1 text-emerald-800">{dispute.resolutionNotes}</p>
                  )}
                </div>
              )}

              {dispute.evidence.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Evidence ({dispute.evidence.length})
                  </h4>
                  {dispute.evidence.map((ev, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge>{ev.submittedByRole}</Badge>
                        <span className="text-slate-400">
                          {new Date(ev.submittedAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-800">{ev.text}</p>
                      {ev.uploadId && (
                        <button
                          type="button"
                          onClick={() => void downloadAttachment(ev.uploadId!)}
                          className="mt-2 inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download attachment ({ev.uploadId.slice(-6)})
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {isParty && dispute.status !== 'resolved' && (
                <form
                  onSubmit={(e) =>
                    void evidenceForm.handleSubmit((v) =>
                      evidenceMutation.mutate({ disputeId: dispute._id, text: v.text }),
                    )(e)
                  }
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
                >
                  <h4 className="text-xs font-semibold text-slate-900">Submit Evidence</h4>

                  {(uploadError !== null || evidenceMutation.isError) && (
                    <ErrorState
                      title="Evidence submission failed"
                      error={uploadError ?? evidenceMutation.error}
                    />
                  )}

                  <FormField
                    id={`ev-text-${dispute._id}`}
                    label="Evidence statement (text required)"
                    error={evidenceForm.formState.errors.text?.message}
                  >
                    <textarea
                      id={`ev-text-${dispute._id}`}
                      rows={2}
                      {...evidenceForm.register('text')}
                      placeholder="Provide context, reproduction steps, or references..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </FormField>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900">
                      <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {selectedFile ? selectedFile.name : 'Attach PNG/JPG/PDF/TXT (optional)'}
                      </span>
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.pdf,.txt"
                        className="hidden"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={evidenceMutation.isPending}
                      className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {evidenceMutation.isPending ? 'Submitting...' : 'Submit Evidence'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
