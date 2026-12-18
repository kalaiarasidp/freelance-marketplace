/**
 * Append-only `auditLogs` collection.
 *
 * Immutability guarantees:
 * - No `updatedAt` timestamp
 * - Mongoose query hooks block all update, replace, and delete operations
 * - Only `auditService.record()` appends entries
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';
import { Role } from '../../types';

export type AuditActorRole = Role | 'system';

export interface IAuditLog extends Document {
  _id: Types.ObjectId;
  actorId: string;
  actorRole: AuditActorRole;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  timestamp: Date;
  requestId: string;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: String, required: true, index: true },
    actorRole: {
      type: String,
      enum: ['client', 'freelancer', 'admin', 'system'],
      required: true,
    },
    action: { type: String, required: true, index: true },
    entityType: { type: String, required: true, index: true },
    entityId: { type: String, required: true, index: true },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    timestamp: { type: Date, required: true, default: Date.now, index: true },
    requestId: { type: String, required: true, index: true },
  },
  {
    timestamps: false,
    collection: 'auditLogs',
  },
);

function rejectAuditMutation(): never {
  throw new Error('auditLogs is append-only: updates and deletes are forbidden');
}

auditLogSchema.pre('updateOne', rejectAuditMutation);
auditLogSchema.pre('updateMany', rejectAuditMutation);
auditLogSchema.pre('findOneAndUpdate', rejectAuditMutation);
auditLogSchema.pre('replaceOne', rejectAuditMutation);
auditLogSchema.pre('deleteOne', rejectAuditMutation);
auditLogSchema.pre('deleteMany', rejectAuditMutation);
auditLogSchema.pre('findOneAndDelete', rejectAuditMutation);

export const AuditLog =
  (models['AuditLog'] as Model<IAuditLog> | undefined) ??
  model<IAuditLog>('AuditLog', auditLogSchema);
