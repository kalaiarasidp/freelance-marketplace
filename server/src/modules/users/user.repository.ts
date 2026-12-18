/**
 * User repository — the ONLY layer allowed to call Mongoose directly for users.
 */
import { ClientSession } from 'mongoose';
import { RegisterBodyInput } from '../auth/auth.validation';
import { IUser, User } from './user.model';

export const userRepository = {
  async findByEmail(email: string): Promise<IUser | null> {
    return User.findOne({ email: email.trim().toLowerCase() }).select('+password');
  },

  async findById(id: string, session?: ClientSession): Promise<IUser | null> {
    return User.findById(id).session(session ?? null);
  },

  async findAll(): Promise<IUser[]> {
    return User.find().sort({ createdAt: -1 });
  },

  async create(data: RegisterBodyInput): Promise<IUser> {
    const user = new User(data);
    return user.save();
  },

  async existsByEmail(email: string): Promise<boolean> {
    const count = await User.countDocuments({ email: email.trim().toLowerCase() });
    return count > 0;
  },

  async creditWallet(
    userId: string,
    amountPaise: number,
    session: ClientSession,
  ): Promise<IUser | null> {
    return User.findByIdAndUpdate(
      userId,
      { $inc: { walletPaise: amountPaise } },
      { new: true, session },
    );
  },

  /**
   * Atomically debits wallet only if balance stays >= 0 (INV-17).
   */
  async debitWalletIfSufficient(
    userId: string,
    amountPaise: number,
    session: ClientSession,
  ): Promise<IUser | null> {
    return User.findOneAndUpdate(
      { _id: userId, walletPaise: { $gte: amountPaise } },
      { $inc: { walletPaise: -amountPaise } },
      { new: true, session },
    );
  },
};
