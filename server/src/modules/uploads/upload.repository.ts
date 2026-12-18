/**
 * Upload repository — Mongoose queries for uploads collection.
 */
import { ClientSession, Types } from 'mongoose';
import { AllowedMimeType } from './fileInspector';
import { IUpload, Upload, UploadPurpose } from './upload.model';

export interface CreateUploadData {
  contractId: string;
  uploadedBy: string;
  purpose: UploadPurpose;
  originalName: string;
  storedKey: string;
  mimeType: AllowedMimeType;
  sizeBytes: number;
}

export const uploadRepository = {
  async create(data: CreateUploadData, session?: ClientSession): Promise<IUpload> {
    const [doc] = await Upload.create(
      [
        {
          contractId: new Types.ObjectId(data.contractId),
          uploadedBy: new Types.ObjectId(data.uploadedBy),
          purpose: data.purpose,
          originalName: data.originalName,
          storedKey: data.storedKey,
          mimeType: data.mimeType,
          sizeBytes: data.sizeBytes,
        },
      ],
      { session },
    );
    return doc!;
  },

  async findById(id: string, session?: ClientSession): Promise<IUpload | null> {
    return Upload.findById(id).session(session ?? null);
  },

  async listByContractId(contractId: string): Promise<IUpload[]> {
    return Upload.find({ contractId: new Types.ObjectId(contractId) })
      .sort({ createdAt: -1 })
      .lean()
      .exec() as unknown as Promise<IUpload[]>;
  },
};
