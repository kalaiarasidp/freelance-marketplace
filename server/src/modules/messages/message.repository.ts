/**
 * Message repository — Mongoose queries for `messages` collection.
 */
import { Types } from 'mongoose';
import { IMessage, Message } from './message.model';

export const messageRepository = {
  async create(contractId: string, senderId: string, body: string): Promise<IMessage> {
    const now = new Date();
    const doc = new Message({
      contractId,
      senderId,
      body,
      readBy: [{ userId: new Types.ObjectId(senderId), readAt: now }],
    });
    return doc.save();
  },

  async findByIdInContract(
    contractId: string,
    messageId: string,
  ): Promise<IMessage | null> {
    return Message.findOne({ _id: messageId, contractId });
  },

  async findPaginatedByContract(
    contractId: string,
    page: number,
    limit: number,
    afterId?: string,
    query?: string,
  ): Promise<{ messages: IMessage[]; total: number }> {
    const filter: Record<string, unknown> = { contractId };
    if (query) {
      filter['body'] = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    if (afterId) {
      filter['_id'] = { $gt: new Types.ObjectId(afterId) };
    }

    const skip = (page - 1) * limit;
    const [messages, total] = await Promise.all([
      Message.find(filter).sort({ createdAt: 1, _id: 1 }).skip(skip).limit(limit),
      Message.countDocuments(filter),
    ]);

    return { messages, total };
  },

  /**
   * Idempotently records a read receipt if `userId` is not already in `readBy`.
   */
  async addReadReceipt(
    contractId: string,
    messageId: string,
    userId: string,
    readAt: Date = new Date(),
  ): Promise<IMessage | null> {
    const updated = await Message.findOneAndUpdate(
      {
        _id: messageId,
        contractId,
        'readBy.userId': { $ne: new Types.ObjectId(userId) },
      },
      {
        $push: {
          readBy: { userId: new Types.ObjectId(userId), readAt },
        },
      },
      { new: true },
    );

    if (updated) return updated;
    return Message.findOne({ _id: messageId, contractId });
  },
};
