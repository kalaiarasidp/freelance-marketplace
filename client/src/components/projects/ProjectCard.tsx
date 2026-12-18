import { SKILL_GROUPS, skillLabel } from '../../constants/skills';
import React from 'react';
import { Calendar } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Project } from '../../api/types';
import { formatPaiseToInr } from '../../utils/money';
import { Badge } from '../ui/Badge';

const STATUS_TONE: Record<Project['status'], 'emerald' | 'neutral' | 'indigo' | 'amber'> = {
  open: 'emerald',
  in_progress: 'indigo',
  completed: 'amber',
  closed: 'neutral',
};

export function ProjectCard({ project }: { project: Project }): React.ReactElement {
  return (
    <Link
      to={`/projects/${project._id}`}
      className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 group-hover:text-indigo-700">
            {project.title}
          </h2>
          <Badge tone={STATUS_TONE[project.status]}>{project.status}</Badge>
        </div>

        <p className="mt-2 line-clamp-2 text-sm text-slate-600">{project.description}</p>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge tone="indigo">{SKILL_GROUPS[project.category].label}</Badge>
          {project.requiredSkills.slice(0, 4).map((skill) => (
            <Badge key={skill}>{skillLabel(skill)}</Badge>
          ))}
          {project.requiredSkills.length > 4 && (
            <Badge>+{project.requiredSkills.length - 4}</Badge>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
          {formatPaiseToInr(project.budgetMinPaise)} – {formatPaiseToInr(project.budgetMaxPaise)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          Due {new Date(project.deadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      </div>
    </Link>
  );
}
