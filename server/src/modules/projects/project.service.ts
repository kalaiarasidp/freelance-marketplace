/**
 * Project service — enforces client ownership, status rules, contract edit lock,
 * soft deletion, and cursor pagination.
 */
import { ClientSession } from 'mongoose';
import { z } from '../../lib/zod';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { decodeCursor, encodeCursor } from '../../utils/cursor';
import { assertOwnership } from '../../utils/ownership';
import { contractService } from '../contracts/contract.service';
import { JOB_TYPES } from '../jobs/job.handlers';
import { jobRepository } from '../jobs/job.repository';
import { IProject, ProjectStatus } from './project.model';
import { ProjectCursor, projectRepository } from './project.repository';
import { buildProjectListCacheKey, projectListCache } from './projectListCache';
import {
  CreateProjectInput,
  EditProjectInput,
  ListProjectsQuery,
} from './project.validation';

const cursorSchema = z.discriminatedUnion('sort', [
  z.object({
    sort: z.literal('newest'),
    createdAt: z.string().datetime(),
    id: z.string().regex(/^[0-9a-fA-F]{24}$/),
  }),
  z.object({
    sort: z.literal('budget'),
    budgetMaxPaise: z.number().int(),
    id: z.string().regex(/^[0-9a-fA-F]{24}$/),
  }),
  z.object({
    sort: z.literal('relevance'),
    textScore: z.number(),
    id: z.string().regex(/^[0-9a-fA-F]{24}$/),
  }),
]);

export interface ProjectListResult {
  projects: IProject[];
  pagination: {
    limit: number;
    hasNext: boolean;
    nextCursor: string | null;
  };
}

export const projectService = {
  async create(actor: JwtPayload, input: CreateProjectInput): Promise<IProject> {
    const project = await projectRepository.create(actor.sub, input);
    projectListCache.invalidate();
    await jobRepository.enqueue({
      type: JOB_TYPES.NOTIFY_MATCHING_FREELANCERS,
      idempotencyKey: `notify:new-project:${project._id.toString()}`,
      payload: { projectId: project._id.toString() },
    });
    return project;
  },

  async getById(id: string, session?: ClientSession): Promise<IProject> {
    const project = await projectRepository.findActiveById(id, session);
    if (!project) {
      throw new HttpError(404, 'Project not found');
    }
    return project;
  },

  async listMine(clientId: string): Promise<IProject[]> {
    return projectRepository.findByClientId(clientId);
  },

  async transitionStatus(
    id: string,
    expectedStatus: ProjectStatus,
    nextStatus: ProjectStatus,
    session?: ClientSession,
  ): Promise<IProject> {
    const updated = await projectRepository.transitionStatus(
      id,
      expectedStatus,
      nextStatus,
      session,
    );
    if (!updated) {
      throw new HttpError(409, `Project is not in ${expectedStatus} status`);
    }
    projectListCache.invalidate();
    return updated;
  },

  async edit(id: string, actor: JwtPayload, input: EditProjectInput): Promise<IProject> {
    const project = await projectRepository.findActiveById(id);
    if (!project) {
      throw new HttpError(404, 'Project not found');
    }

    assertOwnership(project.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can edit this project',
    });

    if (project.status !== 'open') {
      throw new HttpError(409, 'Only open projects can be edited');
    }

    const hasContract = await contractService.existsForProject(id);
    if (hasContract) {
      throw new HttpError(409, 'Project cannot be edited once a contract exists');
    }

    const mergedMin = input.budgetMinPaise ?? project.budgetMinPaise;
    const mergedMax = input.budgetMaxPaise ?? project.budgetMaxPaise;
    if (mergedMax < mergedMin) {
      throw new HttpError(400, 'budgetMaxPaise must be greater than or equal to budgetMinPaise');
    }

    const updated = await projectRepository.updateById(id, input);
    if (!updated) {
      throw new HttpError(404, 'Project not found');
    }
    projectListCache.invalidate();
    return updated;
  },

  async close(id: string, actor: JwtPayload): Promise<IProject> {
    const project = await projectRepository.findActiveById(id);
    if (!project) {
      throw new HttpError(404, 'Project not found');
    }

    assertOwnership(project.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can close this project',
    });

    if (project.status !== 'open') {
      throw new HttpError(409, 'Only open projects can be closed');
    }

    const hasContract = await contractService.existsForProject(id);
    if (hasContract) {
      throw new HttpError(409, 'Cannot close a project with an existing contract');
    }

    const updated = await projectRepository.updateStatus(id, 'closed');
    if (!updated) {
      throw new HttpError(404, 'Project not found');
    }
    projectListCache.invalidate();
    return updated;
  },

  async softDelete(id: string, actor: JwtPayload): Promise<void> {
    const project = await projectRepository.findActiveById(id);
    if (!project) {
      throw new HttpError(404, 'Project not found');
    }

    assertOwnership(project.clientId, actor, {
      allowAdmin: false,
      message: 'Only the owning client can delete this project',
    });

    const hasContract = await contractService.existsForProject(id);
    if (hasContract) {
      throw new HttpError(409, 'Cannot delete a project with an existing contract');
    }

    await projectRepository.softDeleteById(id);
    projectListCache.invalidate();
  },

  async list(query: ListProjectsQuery): Promise<ProjectListResult> {
    const effectiveSort =
      query.sort === 'relevance' && query.q
        ? 'relevance'
        : query.sort === 'relevance'
          ? 'newest'
          : query.sort;

    let decodedCursor: ProjectCursor | undefined;
    if (query.cursor) {
      decodedCursor = decodeCursor(query.cursor, cursorSchema);
      if (decodedCursor.sort !== effectiveSort) {
        throw new HttpError(400, 'Cursor sort mode does not match query sort');
      }
    }

    const cacheKey = buildProjectListCacheKey(query);
    const cached = projectListCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const rows = await projectRepository.listWithCursor(query, decodedCursor);
    const hasNext = rows.length > query.limit;
    const pageRows = hasNext ? rows.slice(0, query.limit) : rows;

    let nextCursor: string | null = null;
    if (hasNext && pageRows.length > 0) {
      const last = pageRows[pageRows.length - 1]!;
      const lastId = last.doc._id.toString();

      if (effectiveSort === 'relevance') {
        nextCursor = encodeCursor({
          sort: 'relevance',
          textScore: last.textScore ?? 0,
          id: lastId,
        });
      } else if (effectiveSort === 'budget') {
        nextCursor = encodeCursor({
          sort: 'budget',
          budgetMaxPaise: last.doc.budgetMaxPaise,
          id: lastId,
        });
      } else {
        nextCursor = encodeCursor({
          sort: 'newest',
          createdAt: new Date(last.doc.createdAt).toISOString(),
          id: lastId,
        });
      }
    }

    const plainProjects = pageRows.map((r) => {
      const maybeDoc = r.doc as IProject & { toObject?: () => IProject };
      return typeof maybeDoc.toObject === 'function' ? maybeDoc.toObject() : r.doc;
    });

    const result: ProjectListResult = {
      projects: plainProjects,
      pagination: {
        limit: query.limit,
        hasNext,
        nextCursor,
      },
    };

    projectListCache.set(cacheKey, result);
    return result;
  },
};
