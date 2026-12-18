/** Restrict access to the specified account roles. */
import { Request, Response, NextFunction } from 'express';
import { Role } from '../types';
import { HttpError } from '../utils/HttpError';

export function requireRole(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new HttpError(401, 'Not authenticated');
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new HttpError(403, 'Insufficient permissions');
    }
    next();
  };
}
