/**
 * app.ts — Express application factory.
 */
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Application, Request } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { generateSpec } from './config/openapi';
import { errorMiddleware } from './middleware/errorMiddleware';
import { requestLogger } from './middleware/requestLogger';
import { sanitizeInputMiddleware } from './middleware/sanitizeMiddleware';
import { createAuthRouter } from './modules/auth/auth.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { contractRouter } from './modules/contracts/contract.routes';
import { gigRouter, orderRouter } from './modules/gigs/gig.routes';
import { contractDisputesRouter, disputeRouter } from './modules/disputes/dispute.routes';
import { projectMatchingRouter } from './modules/matching/matching.routes';
import {
  contractMilestonesRouter,
  milestoneRouter,
} from './modules/milestones/milestone.routes';
import { contractMessagesRouter } from './modules/messages/message.routes';
import { notificationRouter } from './modules/notifications/notification.module';
import { contractPaymentsRouter, paymentRouter } from './modules/payments/payment.routes';
import { profileRouter } from './modules/profiles/profile.routes';
import { projectRouter } from './modules/projects/project.routes';
import {
  projectProposalsRouter,
  proposalRouter,
} from './modules/proposals/proposal.routes';
import { contractReviewsRouter, userReputationRouter } from './modules/reviews/review.routes';
import { contractUploadsRouter, uploadRouter } from './modules/uploads/upload.routes';
import { userRouter } from './modules/users/user.routes';
import { HttpError } from './utils/HttpError';

// Register OpenAPI paths before generateSpec() runs.
import './modules/auth/auth.validation';
import './modules/users/user.validation';
import './modules/profiles/profile.validation';
import './modules/projects/project.validation';
import './modules/proposals/proposal.validation';
import './modules/contracts/contract.validation';
import './modules/milestones/milestone.validation';
import './modules/payments/payment.validation';
import './modules/matching/matching.validation';
import './modules/messages/message.validation';
import './modules/notifications/notification.module';
import './modules/reviews/review.validation';
import './modules/disputes/dispute.validation';
import './modules/uploads/upload.validation';
import './modules/audit/audit.routes';

export interface AppOptions {
  authRateLimitMax?: number;
}

export function createApp(options: AppOptions = {}): Application {
  const app = express();
  const allowedOrigins = env.CLIENT_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(requestLogger);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new HttpError(403, 'CORS origin not allowed'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Request-Id',
        'Idempotency-Key',
        'X-Webhook-Signature',
        'X-Webhook-Timestamp',
      ],
      exposedHeaders: ['X-Request-Id'],
    }),
  );

  // Capture exact raw request bytes for HMAC-SHA256 webhook verification.
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());
  app.use(sanitizeInputMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        uptime: process.uptime(),
        mongoState: mongoose.connection.readyState,
        version: process.env['npm_package_version'] ?? '0.0.0',
      },
    });
  });

  app.get('/health/ready', async (_req, res) => {
    const ready = mongoose.connection.readyState === 1;
    if (!ready || !mongoose.connection.db) {
      res.status(503).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database not connected',
        data: { mongoState: mongoose.connection.readyState },
      });
      return;
    }
    try {
      await mongoose.connection.db.admin().ping();
      res.status(200).json({
        success: true,
        data: { status: 'ready', mongoState: mongoose.connection.readyState },
      });
    } catch {
      res.status(503).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database ping failed',
        data: { mongoState: mongoose.connection.readyState },
      });
    }
  });

  let cachedSpec: ReturnType<typeof generateSpec> | null = null;
  app.use('/api/docs', (_req, _res, next) => {
    if (!cachedSpec) cachedSpec = generateSpec();
    next();
  });
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      swaggerOptions: { url: '/api/docs/spec.json' },
    }),
  );
  app.get('/api/docs/spec.json', (_req, res) => {
    if (!cachedSpec) cachedSpec = generateSpec();
    res.json(cachedSpec);
  });

  app.use('/api/auth', createAuthRouter({ rateLimitMax: options.authRateLimitMax }));
  app.use('/api/users/:userId/reputation', userReputationRouter);
  app.use('/api/users', userRouter);
  app.use('/api/profiles', profileRouter);
  app.use('/api/projects/:projectId/proposals', projectProposalsRouter);
  app.use('/api/projects/:projectId/recommended-freelancers', projectMatchingRouter);
  app.use('/api/projects', projectRouter);
  app.use('/api/proposals', proposalRouter);
  app.use('/api/contracts/:contractId/milestones', contractMilestonesRouter);
  app.use('/api/contracts/:contractId/payments', contractPaymentsRouter);
  app.use('/api/contracts/:contractId/messages', contractMessagesRouter);
  app.use('/api/contracts/:contractId/reviews', contractReviewsRouter);
  app.use('/api/contracts/:contractId/disputes', contractDisputesRouter);
  app.use('/api/contracts/:contractId/uploads', contractUploadsRouter);
  app.use('/api/contracts', contractRouter);
  app.use('/api/gigs', gigRouter);
  app.use('/api/orders', orderRouter);
  app.use('/api/disputes', disputeRouter);
  app.use('/api/uploads', uploadRouter);
  app.use('/api/milestones', milestoneRouter);
  app.use('/api/payments', paymentRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/notifications', notificationRouter);

  app.use(errorMiddleware);

  return app;
}
