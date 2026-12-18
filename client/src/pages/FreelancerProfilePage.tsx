import { SkillPicker } from '../components/ui/SkillPicker';
import React, { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ApiClientError, apiClient, unwrapApiResponse } from '../api/client';
import type { ProjectSkill } from '../api/types';
import { ReputationCard } from '../components/reviews/ReputationCard';
import { ErrorState } from '../components/ui/ErrorState';
import { FormField } from '../components/ui/FormField';
import { LoadingState } from '../components/ui/LoadingState';
import { PROJECT_SKILLS } from '../constants/skills';
import { useAuth } from '../context/AuthContext';

const profileSchema = z.object({
  bio: z.string().trim().max(1000, 'Bio cannot exceed 1000 characters').optional(),
  skills: z
    .array(z.enum(PROJECT_SKILLS))
    .min(1, 'Select at least 1 skill')
    .max(15, 'Select at most 15 skills'),
  rateInr: z.coerce.number().int('Hourly rate must be whole INR').min(1, 'Minimum rate is ₹1'),
  availability: z.enum(['available', 'busy', 'unavailable']),
  weeklyCapacityHours: z.coerce
    .number()
    .int()
    .min(1, 'At least 1 hour/week')
    .max(80, 'Max 80 hours/week'),
  portfolioLinks: z.array(
    z
      .string()
      .url('Must be a valid http(s) URL')
      .refine((u) => u.startsWith('http://') || u.startsWith('https://'), 'Must use http or https'),
  ),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function FreelancerProfilePage(): React.ReactElement {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  const { data: profile, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['my-profile'],
    queryFn: async () => {
      const res = await apiClient.GET('/profiles/me');
      if (res.response.status === 404) {
        return null;
      }
      return unwrapApiResponse(res).data.profile;
    },
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      bio: '',
      skills: [],
      rateInr: 1500,
      availability: 'available',
      weeklyCapacityHours: 30,
      portfolioLinks: [],
    },
  });

  useEffect(() => {
    if (!profile?.freelancer) return;
    reset({
      bio: profile.bio ?? '',
      skills: profile.freelancer.skills,
      rateInr: Math.max(1, Math.round(profile.freelancer.ratePaise / 100)),
      availability: profile.freelancer.availability,
      weeklyCapacityHours: profile.freelancer.weeklyCapacityHours,
      portfolioLinks: profile.freelancer.portfolioLinks ?? [],
    });
  }, [profile, reset]);

  const mutation = useMutation({
    mutationFn: async (values: ProfileFormValues) => {
      setSavedBanner(false);
      const res = await apiClient.PUT('/profiles/me', {
        body: {
          bio: values.bio || undefined,
          skills: values.skills as ProjectSkill[],
          ratePaise: Math.round(values.rateInr * 100),
          availability: values.availability,
          weeklyCapacityHours: values.weeklyCapacityHours,
          portfolioLinks: values.portfolioLinks,
        },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      setSavedBanner(true);
      await queryClient.invalidateQueries({ queryKey: ['my-profile'] });
    },
  });

  const selectedSkills = watch('skills');
  const portfolioLinks = watch('portfolioLinks');

  const toggleSkill = (skill: ProjectSkill): void => {
    const exists = selectedSkills.includes(skill);
    const next = exists
      ? selectedSkills.filter((s) => s !== skill)
      : [...selectedSkills, skill];
    setValue('skills', next, { shouldValidate: true });
  };

  const addPortfolioLink = (): void => {
    const trimmed = linkDraft.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      setLinkError('Portfolio URL must start with http:// or https://');
      return;
    }
    try {
      new URL(trimmed);
    } catch {
      setLinkError('Enter a valid URL');
      return;
    }
    setLinkError(null);
    if (!portfolioLinks.includes(trimmed)) {
      setValue('portfolioLinks', [...portfolioLinks, trimmed], { shouldValidate: true });
    }
    setLinkDraft('');
  };

  const removePortfolioLink = (url: string): void => {
    setValue(
      'portfolioLinks',
      portfolioLinks.filter((l) => l !== url),
      { shouldValidate: true },
    );
  };

  if (isLoading) {
    return <LoadingState message="Loading your freelancer profile..." />;
  }

  if (isError && !(error instanceof ApiClientError && error.status === 404)) {
    return (
      <ErrorState
        title="Could not load profile"
        error={error}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Freelancer Profile</h1>
        <p className="mt-1 text-sm text-slate-600">
          Tell clients what you do, what you charge and when you can start.
        </p>
      </div>

      {user && <ReputationCard userId={user._id} label="Your Verified Reputation Score" />}

      {savedBanner && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          Your profile is up to date.
        </div>
      )}

      {mutation.isError && <ErrorState title="Could not save profile" error={mutation.error} />}

      <form
        onSubmit={(e) => void handleSubmit((v) => mutation.mutate(v))(e)}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <FormField id="bio" label="Professional bio" error={errors.bio?.message}>
          <textarea
            id="bio"
            rows={3}
            {...register('bio')}
            placeholder="What do you love working on? Share a recent project and how you helped."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="rateInr" label="Hourly rate (INR)" error={errors.rateInr?.message}>
            <input
              id="rateInr"
              type="number"
              {...register('rateInr')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>

          <FormField id="availability" label="Availability" error={errors.availability?.message}>
            <select
              id="availability"
              {...register('availability')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="available">Available</option>
              <option value="busy">Busy</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </FormField>

          <FormField
            id="weeklyCapacityHours"
            label="Weekly capacity (hrs)"
            error={errors.weeklyCapacityHours?.message}
          >
            <input
              id="weeklyCapacityHours"
              type="number"
              {...register('weeklyCapacityHours')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>
        </div>

        <div>
          <SkillPicker label="Your skills" selected={selectedSkills} limit={15} onToggle={toggleSkill} />
          {errors.skills && <p className="mt-1 text-xs text-rose-600">{errors.skills.message}</p>}
        </div>

        <div className="space-y-2">
          <label htmlFor="portfolio-draft" className="block text-sm font-medium text-slate-700">
            Portfolio links
          </label>
          <div className="flex gap-2">
            <input
              id="portfolio-draft"
              type="url"
              value={linkDraft}
              onChange={(e) => setLinkDraft(e.target.value)}
              placeholder="https://example.com/portfolio"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={addPortfolioLink}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add
            </button>
          </div>
          {linkError && <p className="text-xs text-rose-600">{linkError}</p>}

          {portfolioLinks.length > 0 && (
            <ul className="space-y-1.5 pt-1">
              {portfolioLinks.map((url) => (
                <li
                  key={url}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                >
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate text-indigo-600 hover:underline"
                  >
                    {url}
                  </a>
                  <button
                    type="button"
                    onClick={() => removePortfolioLink(url)}
                    aria-label={`Remove ${url}`}
                    className="ml-2 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={mutation.isPending}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving profile...' : 'Save profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
