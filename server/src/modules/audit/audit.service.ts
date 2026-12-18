/**
 * Audit service — single service helper for writing immutable audit trail
 * records with actor, action, entity, before, after, timestamp, and requestId.
 */
import { ClientSession } from 'mongoose';
import { requestStore } from '../../config/logger';
import { AuditActorRole, AuditLog, IAuditLog } from './auditLog.model';

export interface RecordAuditParams {
  actorId: string;
  actorRole: AuditActorRole;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export const auditService = {
  async record(
    params: RecordAuditParams,
    session?: ClientSession,
  ): Promise<IAuditLog> {
    const requestId = requestStore.getStore()?.requestId ?? 'system';
    const doc = new AuditLog({
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      before: params.before,
      after: params.after,
      timestamp: new Date(),
      requestId,
    });
    return doc.save({ session });
  },

  async findByEntity(entityType: string, entityId: string): Promise<IAuditLog[]> {
    return AuditLog.find({ entityType, entityId }).sort({ timestamp: 1, _id: 1 });
  },

  async listRecent(params: {
    limit: number;
    entityType?: string;
    action?: string;
  }): Promise<IAuditLog[]> {
    const filter: Record<string, string> = {};
    if (params.entityType) filter['entityType'] = params.entityType;
    if (params.action) filter['action'] = params.action;
    return AuditLog.find(filter).sort({ timestamp: -1, _id: -1 }).limit(params.limit);
  },
};
