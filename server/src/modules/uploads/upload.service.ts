/**
 * Upload service — magic-byte inspection, random stored keys, participant authorization,
 * StorageProvider persistence, and audit logging.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertParticipant } from '../../utils/ownership';
import { auditService } from '../audit/audit.service';
import { contractRepository } from '../contracts/contract.repository';
import { inspectUploadedFile } from './fileInspector';
import { storageProvider } from './storageProvider';
import { IUpload, UploadPurpose } from './upload.model';
import { uploadRepository } from './upload.repository';

export interface UploadDownloadResult {
  upload: IUpload;
  buffer: Buffer;
}

export const uploadService = {
  async uploadForContract(params: {
    contractId: string;
    actor: JwtPayload;
    file?: Express.Multer.File;
    purpose: UploadPurpose;
  }): Promise<IUpload> {
    const { contractId, actor, file, purpose } = params;
    if (!file) {
      throw new HttpError(400, 'File is required under field "file"');
    }

    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }

    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: false,
      message: 'Only contract parties can upload files for this contract',
    });

    const inspected = inspectUploadedFile({
      originalName: file.originalname,
      declaredMimeType: file.mimetype,
      buffer: file.buffer,
    });

    const storedKey = `${crypto.randomUUID()}${inspected.canonicalExt}`;
    const safeOriginalName = path.basename(file.originalname).slice(0, 255) || `file${inspected.canonicalExt}`;

    await storageProvider.save(storedKey, file.buffer);
    try {
      const upload = await uploadRepository.create({
        contractId,
        uploadedBy: actor.sub,
        purpose,
        originalName: safeOriginalName,
        storedKey,
        mimeType: inspected.mimeType,
        sizeBytes: inspected.sizeBytes,
      });

      await auditService.record({
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'UPLOAD_CREATED',
        entityType: 'upload',
        entityId: upload._id.toString(),
        before: null,
        after: {
          contractId,
          purpose,
          mimeType: upload.mimeType,
          sizeBytes: upload.sizeBytes,
          storedKey: upload.storedKey,
        },
      });

      return upload;
    } catch (err) {
      await storageProvider.delete(storedKey);
      throw err;
    }
  },

  async download(uploadId: string, actor: JwtPayload): Promise<UploadDownloadResult> {
    const upload = await uploadRepository.findById(uploadId);
    if (!upload) {
      throw new HttpError(404, 'Upload not found');
    }

    const contract = await contractRepository.findById(upload.contractId.toString());
    if (!contract) {
      throw new HttpError(404, 'Associated contract not found');
    }

    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: true,
      message: 'You do not have permission to download this file',
    });

    const buffer = await storageProvider.read(upload.storedKey);
    return { upload, buffer };
  },
};
