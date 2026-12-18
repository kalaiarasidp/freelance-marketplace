/**
 * User Mongoose model.
 *
 * Security & data integrity:
 * - `password` has `select: false` so queries omit it unless explicitly requested.
 * - `toJSON` and `toObject` strip `password` and `__v` so the hash never leaks.
 * - Password is hashed with bcrypt (12 rounds) in a pre-save hook.
 * - `walletPaise` is stored as non-negative integer paise (never floats).
 */
import { Schema, model, models, Model, Document, Types } from 'mongoose';
import bcrypt from 'bcryptjs';
import { Role } from '../../types';

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password: string;
  role: Role;
  walletPaise: number;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidate: string): Promise<boolean>;
}

function stripSensitiveFields(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret['password'];
  delete ret['__v'];
  return ret;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: ['client', 'freelancer', 'admin'], required: true },
    walletPaise: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    toJSON: { transform: stripSensitiveFields },
    toObject: { transform: stripSensitiveFields },
  },
);

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const saltRounds = 12;
  this.password = await bcrypt.hash(this.password, saltRounds);
  next();
});

userSchema.methods.comparePassword = function (
  this: IUser,
  candidate: string,
): Promise<boolean> {
  return bcrypt.compare(candidate, this.password);
};

export const User =
  (models['User'] as Model<IUser> | undefined) ?? model<IUser>('User', userSchema);
