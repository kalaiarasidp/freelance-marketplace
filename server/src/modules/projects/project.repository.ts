/**
 * Project repository — Mongoose queries, compound tie-broken cursor pagination,
 * and soft-delete exclusion.
 */
import { ClientSession, PipelineStage, Types } from 'mongoose';
import { IProject, Project, ProjectStatus } from './project.model';
import { CreateProjectInput, EditProjectInput, ListProjectsQuery } from './project.validation';

export type ProjectCursor =
  | { sort: 'newest'; createdAt: string; id: string }
  | { sort: 'budget'; budgetMaxPaise: number; id: string }
  | { sort: 'relevance'; textScore: number; id: string };

export interface ProjectListItem {
  doc: IProject;
  textScore?: number;
}

export const projectRepository = {
  async create(clientId: string, data: CreateProjectInput): Promise<IProject> {
    const project = new Project({ ...data, clientId });
    return project.save();
  },

  async findActiveById(id: string, session?: ClientSession): Promise<IProject | null> {
    return Project.findOne({ _id: id, deletedAt: null }).session(session ?? null);
  },

  async findByClientId(clientId: string): Promise<IProject[]> {
    return Project.find({ clientId: new Types.ObjectId(clientId), deletedAt: null })
      .sort({ createdAt: -1, _id: -1 })
      .exec();
  },

  async updateById(id: string, data: EditProjectInput): Promise<IProject | null> {
    return Project.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: data },
      { new: true, runValidators: true },
    );
  },

  async updateStatus(
    id: string,
    status: ProjectStatus,
    session?: ClientSession,
  ): Promise<IProject | null> {
    return Project.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { status } },
      { new: true, session },
    );
  },

  async transitionStatus(
    id: string,
    expectedStatus: ProjectStatus,
    nextStatus: ProjectStatus,
    session?: ClientSession,
  ): Promise<IProject | null> {
    return Project.findOneAndUpdate(
      { _id: id, status: expectedStatus, deletedAt: null },
      { $set: { status: nextStatus } },
      { new: true, session },
    );
  },

  async softDeleteById(id: string, deletedAt: Date = new Date()): Promise<IProject | null> {
    return Project.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { deletedAt } },
      { new: true },
    );
  },

  async listWithCursor(
    query: ListProjectsQuery,
    cursor?: ProjectCursor,
  ): Promise<ProjectListItem[]> {
    const baseFilter: Record<string, unknown> = {
      deletedAt: null,
      status: query.status,
    };

    if (query.category) {
      baseFilter['category'] = query.category;
    }

    if (query.skills && query.skills.length > 0) {
      baseFilter['requiredSkills'] = { $in: query.skills };
    }

    // Interval overlap for budget range [budgetMinPaise, budgetMaxPaise]
    if (query.minBudgetPaise !== undefined) {
      baseFilter['budgetMaxPaise'] = { $gte: query.minBudgetPaise };
    }
    if (query.maxBudgetPaise !== undefined) {
      baseFilter['budgetMinPaise'] = { $lte: query.maxBudgetPaise };
    }

    if (query.deadlineBefore !== undefined || query.deadlineAfter !== undefined) {
      const deadlineCond: Record<string, Date> = {};
      if (query.deadlineBefore) deadlineCond['$lte'] = query.deadlineBefore;
      if (query.deadlineAfter) deadlineCond['$gte'] = query.deadlineAfter;
      baseFilter['deadline'] = deadlineCond;
    }

    if (query.q) {
      baseFilter['$text'] = { $search: query.q };
    }

    const effectiveSort = query.sort === 'relevance' && query.q ? 'relevance' : query.sort === 'relevance' ? 'newest' : query.sort;
    const limitPlusOne = query.limit + 1;

    if (effectiveSort === 'relevance') {
      const pipeline: PipelineStage[] = [
        { $match: baseFilter },
        { $addFields: { textScore: { $meta: 'textScore' } } },
      ];

      if (cursor && cursor.sort === 'relevance') {
        const cursorId = new Types.ObjectId(cursor.id);
        pipeline.push({
          $match: {
            $or: [
              { textScore: { $lt: cursor.textScore } },
              { textScore: cursor.textScore, _id: { $lt: cursorId } },
            ],
          },
        });
      }

      pipeline.push({ $sort: { textScore: -1, _id: -1 } });
      pipeline.push({ $limit: limitPlusOne });

      const rows = await Project.aggregate<IProject & { textScore: number }>(pipeline);
      return rows.map((row) => ({ doc: row, textScore: row.textScore }));
    }

    const filterConditions: Record<string, unknown>[] = [baseFilter];

    if (effectiveSort === 'budget' && cursor && cursor.sort === 'budget') {
      const cursorId = new Types.ObjectId(cursor.id);
      filterConditions.push({
        $or: [
          { budgetMaxPaise: { $lt: cursor.budgetMaxPaise } },
          { budgetMaxPaise: cursor.budgetMaxPaise, _id: { $lt: cursorId } },
        ],
      });
    } else if (effectiveSort === 'newest' && cursor && cursor.sort === 'newest') {
      const cursorDate = new Date(cursor.createdAt);
      const cursorId = new Types.ObjectId(cursor.id);
      filterConditions.push({
        $or: [
          { createdAt: { $lt: cursorDate } },
          { createdAt: cursorDate, _id: { $lt: cursorId } },
        ],
      });
    }

    const finalFilter =
      filterConditions.length === 1 ? baseFilter : { $and: filterConditions };

    const sortSpec: Record<string, 1 | -1> =
      effectiveSort === 'budget'
        ? { budgetMaxPaise: -1, _id: -1 }
        : { createdAt: -1, _id: -1 };

    const docs = await Project.find(finalFilter).sort(sortSpec).limit(limitPlusOne);
    return docs.map((doc) => ({ doc }));
  },
};
