import { SkillPicker } from '../ui/SkillPicker';
import React, { useState } from 'react';
import { Filter, Search, X } from 'lucide-react';
import type { ProjectCategory, ProjectSkill } from '../../api/types';
import { PROJECT_CATEGORIES, SKILL_GROUPS } from '../../constants/skills';

export type ProjectSortOption = 'newest' | 'budget' | 'relevance';

export interface ProjectFiltersState {
  q: string;
  category: ProjectCategory | '';
  skills: ProjectSkill[];
  minBudgetInr: string;
  maxBudgetInr: string;
  deadlineBefore: string;
  sort: ProjectSortOption;
}

interface ProjectFiltersBarProps {
  filters: ProjectFiltersState;
  onChange: (next: ProjectFiltersState) => void;
  onReset: () => void;
}

export function ProjectFiltersBar({
  filters,
  onChange,
  onReset,
}: ProjectFiltersBarProps): React.ReactElement {
  const [searchDraft, setSearchDraft] = useState(filters.q);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const hasActiveFilters = Boolean(
    filters.q ||
      filters.category ||
      filters.skills.length > 0 ||
      filters.minBudgetInr ||
      filters.maxBudgetInr ||
      filters.deadlineBefore ||
      filters.sort !== 'newest',
  );

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    onChange({ ...filters, q: searchDraft.trim() });
  };

  const toggleSkill = (skill: ProjectSkill): void => {
    const exists = filters.skills.includes(skill);
    const skills = exists
      ? filters.skills.filter((s) => s !== skill)
      : [...filters.skills, skill];
    onChange({ ...filters, skills });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="grid gap-3 md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search for projects, like a podcast or a website"
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div className="md:col-span-3">
          <select
            aria-label="Category filter"
            value={filters.category}
            onChange={(e) =>
              onChange({ ...filters, category: e.target.value as ProjectCategory | '' })
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="">All categories</option>
            {PROJECT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {SKILL_GROUPS[cat].label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            aria-label="Sort projects"
            value={filters.sort}
            onChange={(e) => onChange({ ...filters, sort: e.target.value as ProjectSortOption })}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="newest">Newest</option>
            <option value="budget">Highest budget</option>
            <option value="relevance">Relevance</option>
          </select>
        </div>

        <div className="flex gap-2 md:col-span-2">
          <button
            type="submit"
            className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className={`inline-flex items-center justify-center rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
              showAdvanced || filters.skills.length > 0 || filters.minBudgetInr || filters.maxBudgetInr || filters.deadlineBefore
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-300 text-slate-600 hover:bg-slate-50'
            }`}
            title="Toggle skill, budget, and deadline filters"
          >
            <Filter className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {showAdvanced && (
        <div className="space-y-4 border-t border-slate-100 pt-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Min budget (INR)</label>
              <input
                type="number"
                min={0}
                value={filters.minBudgetInr}
                onChange={(e) => onChange({ ...filters, minBudgetInr: e.target.value })}
                placeholder="e.g. 5000"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600">Max budget (INR)</label>
              <input
                type="number"
                min={0}
                value={filters.maxBudgetInr}
                onChange={(e) => onChange({ ...filters, maxBudgetInr: e.target.value })}
                placeholder="e.g. 50000"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600">Deadline before</label>
              <input
                type="date"
                value={filters.deadlineBefore}
                onChange={(e) => onChange({ ...filters, deadlineBefore: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <SkillPicker label="Filter by skill" selected={filters.skills} category={filters.category} onToggle={toggleSkill} />
          </div>
        </div>
      )}

      {hasActiveFilters && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setSearchDraft('');
              onReset();
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear all filters
          </button>
        </div>
      )}
    </form>
  );
}
