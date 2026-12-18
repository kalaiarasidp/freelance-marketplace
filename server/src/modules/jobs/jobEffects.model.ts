/**
 * Side-effect & idempotency collections used by background job handlers:
 * - ProcessedEffect (`processedJobEffects`): unique `key` prevents duplicate side effects.
 * - Notification (`notifications`): user notifications with unique `dedupKey`.
 * - MockEmail (`mockEmails`): simulated outbound emails with unique `dedupKey`.
 * - DailyAnalytics (`analyticsSnapshots`): daily marketplace snapshots keyed by `dateKey`.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export interface IProcessedEffect extends Document {
  _id: Types.ObjectId;
  key: string;
  handlerType: string;
  createdAt: Date;
}

const processedEffectSchema = new Schema<IProcessedEffect>(
  {
    key: { type: String, required: true, unique: true },
    handlerType: { type: String, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'processedJobEffects',
  },
);

export const ProcessedEffect =
  (models['ProcessedEffect'] as Model<IProcessedEffect> | undefined) ??
  model<IProcessedEffect>('ProcessedEffect', processedEffectSchema);

export interface INotification extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: string;
  title: string;
  body: string;
  dedupKey: string;
  metadata?: Record<string, unknown>;
  read: boolean;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    dedupKey: { type: String, required: true, unique: true },
    metadata: { type: Schema.Types.Mixed },
    read: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'notifications' },
);

export const Notification =
  (models['Notification'] as Model<INotification> | undefined) ??
  model<INotification>('Notification', notificationSchema);

export interface IMockEmail extends Document {
  _id: Types.ObjectId;
  to: string;
  subject: string;
  body: string;
  dedupKey: string;
  createdAt: Date;
}

const mockEmailSchema = new Schema<IMockEmail>(
  {
    to: { type: String, required: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    dedupKey: { type: String, required: true, unique: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'mockEmails' },
);

export const MockEmail =
  (models['MockEmail'] as Model<IMockEmail> | undefined) ??
  model<IMockEmail>('MockEmail', mockEmailSchema);

export interface IDailyAnalytics extends Document {
  _id: Types.ObjectId;
  dateKey: string;
  metrics: {
    totalUsers: number;
    openProjects: number;
    activeContracts: number;
    completedContracts: number;
    succeededPaymentsPaise: number;
  };
  createdAt: Date;
}

const dailyAnalyticsSchema = new Schema<IDailyAnalytics>(
  {
    dateKey: { type: String, required: true, unique: true },
    metrics: {
      totalUsers: { type: Number, required: true },
      openProjects: { type: Number, required: true },
      activeContracts: { type: Number, required: true },
      completedContracts: { type: Number, required: true },
      succeededPaymentsPaise: { type: Number, required: true },
    },
  },
  { timestamps: true, collection: 'analyticsSnapshots' },
);

export const DailyAnalytics =
  (models['DailyAnalytics'] as Model<IDailyAnalytics> | undefined) ??
  model<IDailyAnalytics>('DailyAnalytics', dailyAnalyticsSchema);
