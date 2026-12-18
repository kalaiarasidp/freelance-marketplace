/**
 * Exports the live OpenAPI 3.0 spec generated from all server Zod schemas
 * to stdout or a target file without needing a running MongoDB connection.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

// Ensure env validation succeeds in codegen contexts without a local .env
process.env['NODE_ENV'] = process.env['NODE_ENV'] ?? 'development';
process.env['MONGODB_URI'] = process.env['MONGODB_URI'] ?? 'mongodb://127.0.0.1:27017/skillbridge';
process.env['JWT_SECRET'] = process.env['JWT_SECRET'] ?? 'codegen-secret-at-least-16-chars';
process.env['WEBHOOK_SECRET'] =
  process.env['WEBHOOK_SECRET'] ?? 'codegen-webhook-secret-at-least-16';
process.env['CLIENT_ORIGIN'] = process.env['CLIENT_ORIGIN'] ?? 'http://localhost:5173';

import { generateSpec } from '../config/openapi';

// Register all module paths before generateSpec()
import '../modules/auth/auth.validation';
import '../modules/users/user.validation';
import '../modules/profiles/profile.validation';
import '../modules/projects/project.validation';
import '../modules/proposals/proposal.validation';
import '../modules/contracts/contract.validation';
import '../modules/gigs/gig.validation';
import '../modules/milestones/milestone.validation';
import '../modules/payments/payment.validation';
import '../modules/payments/razorpay.validation';
import '../modules/matching/matching.validation';
import '../modules/messages/message.validation';
import '../modules/notifications/notification.module';
import '../modules/reviews/review.validation';
import '../modules/disputes/dispute.validation';
import '../modules/uploads/upload.validation';
import '../modules/audit/audit.routes';

async function main(): Promise<void> {
  const outArg = process.argv[2] ?? path.resolve(__dirname, '../../../client/src/api/openapi.json');
  const spec = generateSpec();
  await fs.mkdir(path.dirname(outArg), { recursive: true });
  await fs.writeFile(outArg, JSON.stringify(spec, null, 2) + '\n', 'utf-8');
  console.warn(`OpenAPI spec written to ${outArg}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
