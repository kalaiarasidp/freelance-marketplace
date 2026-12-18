/**
 * Review repository — persistence for `reviews`.
 */
import { ClientSession } from 'mongoose';
import { IReview, Review } from './review.model';

export interface CreateReviewRecord {
  contractId: string;
  projectId: string;
  reviewerId: string;
  revieweeId: string;
  rating: number;
  comment: string;
  onTimeDelivery: boolean;
}

export const reviewRepository = {
  async create(data: CreateReviewRecord, session: ClientSession): Promise<IReview> {
    const doc = new Review(data);
    return doc.save({ session });
  },

  async findByContractAndReviewer(
    contractId: string,
    reviewerId: string,
    session?: ClientSession,
  ): Promise<IReview | null> {
    return Review.findOne({ contractId, reviewerId }).session(session ?? null);
  },

  async findByContractId(contractId: string): Promise<IReview[]> {
    return Review.find({ contractId }).sort({ createdAt: 1 });
  },

  async findByRevieweeId(revieweeId: string): Promise<IReview[]> {
    return Review.find({ revieweeId }).sort({ createdAt: -1 });
  },
};
