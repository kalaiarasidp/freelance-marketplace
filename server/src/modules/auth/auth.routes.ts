/**
 * Auth routes — factory function so each createApp() gets isolated in-memory
 * rate-limiter state (clean for tests and horizontal clarity).
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { HttpError } from '../../utils/HttpError';
import { authController } from './auth.controller';
import { loginBodySchema, registerBodySchema } from './auth.validation';

export interface AuthRouterOptions {
  /** Max requests per IP per 15-minute window on login/register. */
  rateLimitMax?: number;
}

function createAuthRateLimiter(limit: number) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new HttpError(429, 'Too many authentication attempts, please try again later'));
    },
  });
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const limit = options.rateLimitMax ?? 10;

  const registerLimiter = createAuthRateLimiter(limit);
  const loginLimiter = createAuthRateLimiter(limit);
  const refreshLimiter = createAuthRateLimiter(limit * 5);

  router.post(
    '/register',
    registerLimiter,
    validate({ body: registerBodySchema }),
    authController.register,
  );

  router.post(
    '/login',
    loginLimiter,
    validate({ body: loginBodySchema }),
    authController.login,
  );

  router.post('/refresh', refreshLimiter, authController.refresh);
  router.post('/logout', authController.logout);

  router.post(
    '/logout-all',
    requireAuth,
    requireRole('client', 'freelancer', 'admin'),
    authController.logoutAll,
  );

  return router;
}
