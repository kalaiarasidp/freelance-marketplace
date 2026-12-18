/**
 * Project Mongoose model with minimal, ESR-aligned indexes.
 *
 * Indexes (6 total — no redundant prefixes):
 * 1. project_text_idx        { title: 'text', description: 'text' }
 *    -> Full-text search (?q=...) and $meta: 'textScore' relevance ranking.
 * 2. project_newest_idx      { deletedAt: 1, status: 1, createdAt: -1, _id: -1 }
 *    -> Default browse + newest cursor pagination with zero in-memory SORT.
 * 3. project_category_idx    { deletedAt: 1, status: 1, category: 1, createdAt: -1, _id: -1 }
 *    -> Category filter + newest cursor pagination (ESR: Equality on category before Sort).
 * 4. project_skills_idx      { deletedAt: 1, status: 1, requiredSkills: 1, createdAt: -1, _id: -1 }
 *    -> Multikey index for ?skills=... filter + newest cursor pagination.
 * 5. project_budget_idx      { deletedAt: 1, status: 1, budgetMaxPaise: -1, _id: -1 }
 *    -> Budget descending sort & minBudgetPaise range queries without in-memory SORT.
 * 6. project_deadline_idx    { deletedAt: 1, status: 1, deadline: 1, _id: -1 }
 *    -> Deadline range filtering (?deadlineBefore=...&deadlineAfter=...).
 *
 * Verify index usage in mongosh:
 *   db.projects.find({ deletedAt: null, status: 'open' })
 *     .sort({ createdAt: -1, _id: -1 })
 *     .limit(20)
 *     .explain('executionStats')
 *   // Expect: winningPlan.stage === 'LIMIT' -> 'FETCH' -> 'IXSCAN' (indexName: 'project_newest_idx'),
 *   // NO 'SORT' stage, and executionStats.totalDocsExamined === 20.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';
import {
  ALLOWED_CATEGORIES,
  ALLOWED_SKILLS,
  AllowedCategory,
  AllowedSkill,
} from '../../constants/skills';
import { projectListCache } from './projectListCache';

export type ProjectStatus = 'open' | 'closed' | 'in_progress' | 'completed';

export interface IProject extends Document {
  _id: Types.ObjectId;
  clientId: Types.ObjectId;
  title: string;
  description: string;
  requiredSkills: AllowedSkill[];
  category: AllowedCategory;
  budgetMinPaise: number;
  budgetMaxPaise: number;
  deadline: Date;
  status: ProjectStatus;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const projectSchema = new Schema<IProject>(
  {
    clientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    requiredSkills: {
      type: [String],
      enum: ALLOWED_SKILLS,
      required: true,
    },
    category: {
      type: String,
      enum: ALLOWED_CATEGORIES,
      required: true,
    },
    budgetMinPaise: { type: Number, required: true, min: 100 },
    budgetMaxPaise: { type: Number, required: true, min: 100 },
    deadline: { type: Date, required: true },
    status: {
      type: String,
      enum: ['open', 'closed', 'in_progress', 'completed'],
      default: 'open',
    },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

projectSchema.index(
  { title: 'text', description: 'text' },
  { weights: { title: 10, description: 2 }, name: 'project_text_idx' },
);
projectSchema.index(
  { deletedAt: 1, status: 1, createdAt: -1, _id: -1 },
  { name: 'project_newest_idx' },
);
projectSchema.index(
  { deletedAt: 1, status: 1, category: 1, createdAt: -1, _id: -1 },
  { name: 'project_category_idx' },
);
projectSchema.index(
  { deletedAt: 1, status: 1, requiredSkills: 1, createdAt: -1, _id: -1 },
  { name: 'project_skills_idx' },
);
projectSchema.index(
  { deletedAt: 1, status: 1, budgetMaxPaise: -1, _id: -1 },
  { name: 'project_budget_idx' },
);
projectSchema.index(
  { deletedAt: 1, status: 1, deadline: 1, _id: -1 },
  { name: 'project_deadline_idx' },
);

projectSchema.post('deleteMany', () => {
  projectListCache.invalidate();
});

export const Project =
  (models['Project'] as Model<IProject> | undefined) ??
  model<IProject>('Project', projectSchema);
