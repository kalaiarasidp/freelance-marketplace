import { useState } from 'react';
import type { ProjectCategory, ProjectSkill } from '../../api/types';
import { PROJECT_CATEGORIES, SKILL_GROUPS, skillLabel } from '../../constants/skills';

interface Props {
  label: string;
  selected: ProjectSkill[];
  onToggle: (skill: ProjectSkill) => void;
  category?: ProjectCategory | '';
  limit?: number;
}

export function SkillPicker({ label, selected, onToggle, category, limit }: Props) {
  const [query, setQuery] = useState('');
  const term = query.toLowerCase().trim();
  const categories = category ? [category] : PROJECT_CATEGORIES;
  const matches = (term ? PROJECT_CATEGORIES : categories).map(key => {
    const { label, skills } = SKILL_GROUPS[key];
    return { label, skills: skills.filter(skill => !selected.includes(skill) &&
      (label + ' ' + skillLabel(skill) + ' ' + skill).toLowerCase().includes(term)) };
  }).filter(group => group.skills.length > 0);

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="text-sm font-medium text-slate-700">
        {label} {limit && <span className="text-slate-500">({selected.length}/{limit})</span>}
      </legend>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selected.map(skill => (
            <button type="button" key={skill} onClick={() => onToggle(skill)}
              aria-label={'Remove ' + skillLabel(skill)}
              className="rounded-full bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700">
              {skillLabel(skill)} ×
            </button>
          ))}
        </div>
      )}
      <input type="search" aria-label="Search all skills" placeholder="Search all skills, like editing or React"
        value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-indigo-500" />
      <div className="max-h-56 space-y-3 overflow-y-auto p-1">
        {matches.map(group => (
          <div key={group.label}>
            <p className="mb-1.5 text-xs font-semibold text-slate-500">{group.label}</p>
            <div className="flex flex-wrap gap-2">
              {group.skills.map(skill => (
                <button key={skill} type="button" onClick={() => onToggle(skill)}
                  disabled={limit !== undefined && selected.length >= limit}
                  className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-indigo-100 disabled:opacity-50">
                  {skillLabel(skill)}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!matches.length && <p className="text-sm text-slate-500">No more matches. Try another skill.</p>}
      </div>
    </fieldset>
  );
}
