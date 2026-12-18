import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Contract } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';
import { LoadingState } from '../ui/LoadingState';

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(5, 'Comment must be at least 5 characters').max(1000),
  onTimeDelivery: z.boolean(),
});

type ReviewFormValues = z.infer<typeof reviewSchema>;

interface ContractReviewsPanelProps {
  contractId: string;
  contractStatus: Contract['status'];
  isParty: boolean;
}

export function ContractReviewsPanel({
  contractId,
  contractStatus,
  isParty,
}: ContractReviewsPanelProps): React.ReactElement {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const reviewsQuery = useQuery({
    queryKey: ['contract-reviews', contractId],
    queryFn: async () => {
      const res = await apiClient.GET('/contracts/{contractId}/reviews', {
        params: { path: { contractId } },
      });
      return unwrapApiResponse(res);
    },
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ReviewFormValues>({
    resolver: zodResolver(reviewSchema),
    defaultValues: { rating: 5, comment: '', onTimeDelivery: true },
  });

  const selectedRating = watch('rating');

  const mutation = useMutation({
    mutationFn: async (values: ReviewFormValues) => {
      const res = await apiClient.POST('/contracts/{contractId}/reviews', {
        params: { path: { contractId } },
        body: values,
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      reset();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contract-reviews', contractId] }),
        queryClient.invalidateQueries({ queryKey: ['user-reputation'] }),
      ]);
    },
  });

  const reviews = reviewsQuery.data?.data.reviews ?? [];
  const alreadyReviewed = reviews.some((r) => r.reviewerId === user?._id);
  const canSubmit = contractStatus === 'completed' && isParty && !alreadyReviewed;

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Verified Reviews</h2>
          <p className="text-xs text-slate-500">
            One verified review per party, unlocked strictly after contract completion.
          </p>
        </div>
        <Badge tone={contractStatus === 'completed' ? 'emerald' : 'neutral'}>
          {contractStatus === 'completed' ? 'Reviews open' : 'Available after completion'}
        </Badge>
      </div>

      {canSubmit && (
        <form
          onSubmit={(e) => void handleSubmit((v) => mutation.mutate(v))(e)}
          className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4"
        >
          <h3 className="text-sm font-semibold text-slate-900">Leave a Verified Review</h3>

          {mutation.isError && (
            <ErrorState title="Could not submit review" error={mutation.error} />
          )}

          <div>
            <span className="block text-xs font-medium text-slate-700">Rating</span>
            <div className="mt-1.5 flex gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  aria-label={`Rate ${star} stars`}
                  onClick={() => setValue('rating', star, { shouldValidate: true })}
                  className="rounded-md p-1 transition hover:bg-white"
                >
                  <Star
                    className={`h-5 w-5 ${
                      star <= selectedRating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-300'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <FormField id="review-comment" label="Comment" error={errors.comment?.message}>
            <textarea
              id="review-comment"
              rows={3}
              {...register('comment')}
              placeholder="How was it working together? What went well, and what could be better?"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </FormField>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              {...register('onTimeDelivery')}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            Delivered on schedule
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={mutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {mutation.isPending ? 'Submitting...' : 'Submit Verified Review'}
            </button>
          </div>
        </form>
      )}

      {reviewsQuery.isLoading ? (
        <LoadingState message="Loading reviews..." />
      ) : reviewsQuery.isError ? (
        <ErrorState
          title="Could not load reviews"
          error={reviewsQuery.error}
          onRetry={() => void reviewsQuery.refetch()}
        />
      ) : reviews.length === 0 ? (
        <EmptyState
          title="No verified reviews yet"
          description={
            contractStatus === 'completed'
              ? 'Both contract parties can each submit one verified review.'
              : 'Reviews become available once the client marks this contract completed.'
          }
        />
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
            <div key={review._id} className="rounded-lg border border-slate-200 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {review.rating} / 5
                  </span>
                  <Badge tone={review.onTimeDelivery ? 'emerald' : 'amber'}>
                    {review.onTimeDelivery ? 'On time' : 'Late delivery'}
                  </Badge>
                </div>
                <span className="text-xs text-slate-400">
                  Reviewer {review.reviewerId.slice(-6)} ·{' '}
                  {new Date(review.createdAt).toLocaleDateString()}
                </span>
              </div>
              <p className="mt-2 text-slate-700">{review.comment}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
