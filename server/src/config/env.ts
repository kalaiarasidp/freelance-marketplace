/**
 * env.ts — parse and validate all environment variables at startup.
 *
 * Design decision: Fail fast. If a required variable is missing or malformed,
 * the process exits immediately instead of silently using `undefined`.
 */
import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PAYMENT_MODE: z.enum(['simulated', 'razorpay']).default('simulated'),
  RAZORPAY_KEY_ID: z.string().trim().optional(),
  RAZORPAY_KEY_SECRET: z.string().trim().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().url('MONGODB_URI must be a valid connection string'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  /** Short-lived access token lifetime (15 minutes by default). */
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  /** Refresh token lifetime in days (7 days by default). */
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  /** HMAC-SHA256 secret for verifying simulated payment webhook signatures. */
  WEBHOOK_SECRET: z.string().min(16, 'WEBHOOK_SECRET must be at least 16 characters'),
  /** Run MongoDB background job worker & cron inside the API process (set 'false' to split into src/worker.ts). */
  RUN_WORKER_IN_PROCESS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  /** Local disk directory for uploaded evidence/deliverables (ephemeral in PaaS; use cloud StorageProvider in prod). */
  UPLOAD_DIR: z.string().default('./uploads'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  /** Comma-separated allowed CORS origin(s) for strict browser origin enforcement. */
  CLIENT_ORIGIN: z
    .string()
    .min(1)
    .refine(
      (val) =>
        val
          .split(',')
          .map((s) => s.trim())
          .every((u) => {
            try {
              new URL(u);
              return true;
            } catch {
              return false;
            }
          }),
      'CLIENT_ORIGIN must contain valid URL(s)',
    ),
  /** Number of reverse-proxy hops to trust (1 behind Render/Nginx/Cloudflare, 0 locally). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  /** Cookie Secure flag override ('auto' -> true outside development). */
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
}).refine((config) => config.PAYMENT_MODE === 'simulated' || Boolean(
  config.RAZORPAY_KEY_ID && /^rzp_(test|live)_\w+$/.test(config.RAZORPAY_KEY_ID) &&
  config.RAZORPAY_KEY_SECRET && config.RAZORPAY_WEBHOOK_SECRET
), {
  message: 'Razorpay mode requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET',
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌  Invalid environment variables:\n', parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
