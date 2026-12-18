/**
 * Message Mongoose model — persisted contract chat messages with read receipts.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';

export interface IReadReceipt {
  userId: Types.ObjectId;
  readAt: Date;
}

export interface IMessage extends Document {
  _id: Types.ObjectId;
  contractId: Types.ObjectId;
  senderId: Types.ObjectId;
  body: string;
  readBy: IReadReceipt[];
  createdAt: Date;
  updatedAt: Date;
}

const readReceiptSchema = new Schema<IReadReceipt>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    readAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const messageSchema = new Schema<IMessage>(
  {
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    readBy: { type: [readReceiptSchema], default: [] },
  },
  { timestamps: true, collection: 'messages' },
);

messageSchema.index({ contractId: 1, createdAt: 1, _id: 1 });

export const Message =
  (models['Message'] as Model<IMessage> | undefined) ??
  model<IMessage>('Message', messageSchema);
