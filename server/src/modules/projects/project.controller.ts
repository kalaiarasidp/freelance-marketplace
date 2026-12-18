/**
 * Project controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { projectService } from './project.service';
import {
  CreateProjectInput,
  EditProjectInput,
  ListProjectsQuery,
  ProjectIdParam,
} from './project.validation';

export const projectController = {
  create: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const project = await projectService.create(req.user!, req.body as CreateProjectInput);
    const response: ApiResponse = {
      success: true,
      data: { project },
      message: 'Project created',
    };
    res.status(201).json(response);
  }),

  list: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const result = await projectService.list(req.query as unknown as ListProjectsQuery);
    res.status(200).json({
      success: true,
      data: result.projects,
      pagination: result.pagination,
    });
  }),

  listMine: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const projects = await projectService.listMine(req.user!.sub);
    const response: ApiResponse = { success: true, data: { projects } };
    res.status(200).json(response);
  }),

  getOne: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProjectIdParam;
    const project = await projectService.getById(id);
    const response: ApiResponse = { success: true, data: { project } };
    res.status(200).json(response);
  }),

  edit: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProjectIdParam;
    const project = await projectService.edit(id, req.user!, req.body as EditProjectInput);
    const response: ApiResponse = {
      success: true,
      data: { project },
      message: 'Project updated',
    };
    res.status(200).json(response);
  }),

  close: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProjectIdParam;
    const project = await projectService.close(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: { project },
      message: 'Project closed',
    };
    res.status(200).json(response);
  }),

  softDelete: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as ProjectIdParam;
    await projectService.softDelete(id, req.user!);
    const response: ApiResponse = {
      success: true,
      message: 'Project deleted',
    };
    res.status(200).json(response);
  }),
};
