/**
 * Profile Mongoose model — supports both `freelancer` and `client` profiles,
 * linked 1:1 to `User` via `userId`.
 */
import { Document, Model, Schema, Types, model, models } from 'mongoose';
import { ALLOWED_SKILLS, AllowedSkill } from '../../constants/skills';

export type AvailabilityStatus = 'available' | 'busy' | 'unavailable';
export type CompanySize = 'solo' | '2-10' | '11-50' | '51-200' | '200+';
export type ProfileType = 'freelancer' | 'client';

export interface IFreelancerDetails {
  skills: AllowedSkill[];
  ratePaise: number;
  availability: AvailabilityStatus;
  weeklyCapacityHours: number;
  portfolioLinks: string[];
  activeWorkloadHours: number;
  completedContractsCount: number;
  avgRating: number;
  reviewCount: number;
}

export interface IClientDetails {
  companyName: string;
  companyWebsite?: string;
  industry: string;
  companySize: CompanySize;
  companyDescription?: string;
}

export interface IProfile extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  profileType: ProfileType;
  bio?: string;
  freelancer?: IFreelancerDetails;
  client?: IClientDetails;
  privateNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const freelancerSchema = new Schema<IFreelancerDetails>(
  {
    skills: {
      type: [String],
      enum: ALLOWED_SKILLS,
      default: [],
      index: true,
    },
    ratePaise: { type: Number, required: true, min: 100 },
    availability: {
      type: String,
      enum: ['available', 'busy', 'unavailable'],
      default: 'available',
    },
    weeklyCapacityHours: { type: Number, required: true, min: 1, max: 80 },
    portfolioLinks: { type: [String], default: [] },
    activeWorkloadHours: { type: Number, default: 0, min: 0 },
    completedContractsCount: { type: Number, default: 0, min: 0 },
    avgRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const clientSchema = new Schema<IClientDetails>(
  {
    companyName: { type: String, required: true, trim: true, maxlength: 120 },
    companyWebsite: { type: String, trim: true },
    industry: { type: String, required: true, trim: true, maxlength: 80 },
    companySize: {
      type: String,
      enum: ['solo', '2-10', '11-50', '51-200', '200+'],
      required: true,
    },
    companyDescription: { type: String, trim: true, maxlength: 1000 },
  },
  { _id: false },
);

const profileSchema = new Schema<IProfile>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    profileType: { type: String, enum: ['freelancer', 'client'], required: true },
    bio: { type: String, trim: true, maxlength: 1000 },
    freelancer: { type: freelancerSchema, required: false },
    client: { type: clientSchema, required: false },
    // Private metadata — never included in public profile projections.
    privateNotes: { type: String, select: false },
  },
  { timestamps: true },
);

export const Profile =
  (models['Profile'] as Model<IProfile> | undefined) ??
  model<IProfile>('Profile', profileSchema);
