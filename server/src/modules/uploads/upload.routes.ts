/**
 * Upload controller & routes — memory-buffered multer intake + magic-byte validation
 * + authorized download.
 */
import { Request, Response, Router } from 'express';
import multer from 'multer';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { uploadService } from './upload.service';
import {
  UploadContractIdParam,
  uploadContractIdParamSchema,
  UploadIdParam,
  uploadIdParamSchema,
  UploadPurposeInput,
  uploadPurposeBodySchema,
} from './upload.validation';

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export const uploadController = {
  create: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as UploadContractIdParam;
    const { purpose } = req.body as UploadPurposeInput;
    const upload = await uploadService.uploadForContract({
      contractId,
      actor: req.user!,
      file: req.file,
      purpose,
    });
    const response: ApiResponse = {
      success: true,
      data: { upload },
      message: 'File uploaded',
    };
    res.status(201).json(response);
  }),

  download: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as UploadIdParam;
    const { upload, buffer } = await uploadService.download(id, req.user!);
    const safeFilename = upload.originalName.replace(/["\\/\r\n]/g, '_');
    res.setHeader('Content-Type', upload.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.status(200).send(buffer);
  }),
};

const contractUploadsRouter = Router({ mergeParams: true });

contractUploadsRouter.post(
  '/',
  requireAuth,
  requireRole('client', 'freelancer'),
  validate({ params: uploadContractIdParamSchema }),
  uploadMiddleware.single('file'),
  validate({ body: uploadPurposeBodySchema }),
  uploadController.create,
);

const uploadRouter = Router();

uploadRouter.get(
  '/:id/download',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: uploadIdParamSchema }),
  uploadController.download,
);

export { contractUploadsRouter, uploadRouter };
