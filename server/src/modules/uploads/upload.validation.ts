/**
 * Upload Zod validation schemas + OpenAPI path registrations.
 */
import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { errorResponseSchema } from '../auth/auth.validation';

export const uploadContractIdParamSchema = z.object({
  contractId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid contractId format'),
});

export const uploadIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid uploadId format'),
});

export const uploadPurposeBodySchema = z
  .object({
    purpose: z.enum(['deliverable', 'dispute_evidence']).default('deliverable'),
  })
  .openapi('UploadBody');

export type UploadContractIdParam = z.infer<typeof uploadContractIdParamSchema>;
export type UploadIdParam = z.infer<typeof uploadIdParamSchema>;
export type UploadPurposeInput = z.infer<typeof uploadPurposeBodySchema>;

registry.registerPath({
  method: 'post',
  path: '/contracts/{contractId}/uploads',
  tags: ['Uploads'],
  summary: 'Upload deliverable or dispute evidence file (magic-byte verified)',
  security: [{ bearerAuth: [] }],
  request: { params: uploadContractIdParamSchema },
  responses: {
    201: {
      description: 'File uploaded',
      content: { 'application/json': { schema: z.object({ success: z.literal(true) }) } },
    },
    400: {
      description: 'Invalid file content, MIME, or extension',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    413: {
      description: 'File too large',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/uploads/{id}/download',
  tags: ['Uploads'],
  summary: 'Authorized download of a contract upload',
  security: [{ bearerAuth: [] }],
  request: { params: uploadIdParamSchema },
  responses: {
    200: {
      description: 'Raw file stream',
      content: { 'application/octet-stream': { schema: z.string() } },
    },
    403: {
      description: 'Forbidden',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
