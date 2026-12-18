/**
 * Upload Mongoose model — tracks contract-scoped deliverable and dispute evidence files.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';
import { AllowedMimeType } from './fileInspector';

export type UploadPurpose = 'deliverable' | 'dispute_evidence';

export interface IUpload extends Document {
  _id: Types.ObjectId;
  contractId: Types.ObjectId;
  uploadedBy: Types.ObjectId;
  purpose: UploadPurpose;
  originalName: string;
  storedKey: string;
  mimeType: AllowedMimeType;
  sizeBytes: number;
  createdAt: Date;
  updatedAt: Date;
}

const uploadSchema = new Schema<IUpload>(
  {
    contractId: {
      type: Schema.Types.ObjectId,
      ref: 'Contract',
      required: true,
      index: true,
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    purpose: {
      type: String,
      enum: ['deliverable', 'dispute_evidence'],
      required: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    storedKey: {
      type: String,
      required: true,
      unique: true,
    },
    mimeType: {
      type: String,
      enum: ['image/png', 'image/jpeg', 'application/pdf', 'text/plain'],
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
  },
  {
    collection: 'uploads',
    timestamps: true,
  },
);

export const Upload =
  (models['Upload'] as Model<IUpload> | undefined) ?? model<IUpload>('Upload', uploadSchema);
