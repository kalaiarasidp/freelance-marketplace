/**
 * requireAuth middleware — verifies the Bearer JWT access token in the
 * Authorization header and attaches the decoded payload to `req.user`.
 *
 * Design decision: Stateless verification of short-lived (15m) access tokens.
 * No database query per request; revocation for sessions happens via refresh
 * token families in the auth module.
 */
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { JwtPayload } from '../types';
import { HttpError } from '../utils/HttpError';

/* eslint-disable @typescript-eslint/no-namespace */
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}
/* eslint-enable @typescript-eslint/no-namespace */

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new HttpError(401, 'No bearer token provided');
  }

  const token = header.slice(7);
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    req.user = payload;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new HttpError(401, 'Access token expired');
    }
    throw new HttpError(401, 'Invalid token');
  }
}
