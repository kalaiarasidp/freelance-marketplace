/**
 * Profile repository — Mongoose queries for `profiles` collection.
 */
import {
  IClientDetails,
  IFreelancerDetails,
  IProfile,
  Profile,
  ProfileType,
} from './profile.model';

export interface UpsertProfilePayload {
  userId: string;
  profileType: ProfileType;
  bio?: string;
  freelancer?: Partial<IFreelancerDetails>;
  client?: IClientDetails;
}

export const profileRepository = {
  async findByUserId(userId: string): Promise<IProfile | null> {
    return Profile.findOne({ userId });
  },

  async findAllFreelancerProfiles(): Promise<IProfile[]> {
    return Profile.find({
      profileType: 'freelancer',
      freelancer: { $exists: true },
    }).populate('userId', 'name');
  },

  async upsertByUserId(payload: UpsertProfilePayload): Promise<IProfile> {
    const updateDoc: Record<string, unknown> = {
      profileType: payload.profileType,
      bio: payload.bio,
    };

    if (payload.profileType === 'freelancer' && payload.freelancer) {
      updateDoc['freelancer'] = payload.freelancer;
      updateDoc['$unset'] = { client: '' };
    } else if (payload.profileType === 'client' && payload.client) {
      updateDoc['client'] = payload.client;
      updateDoc['$unset'] = { freelancer: '' };
    }

    const { $unset, ...$set } = updateDoc;
    const mongoUpdate: Record<string, unknown> = { $set };
    if ($unset) {
      mongoUpdate['$unset'] = $unset;
    }

    const profile = await Profile.findOneAndUpdate(
      { userId: payload.userId },
      mongoUpdate,
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );

    return profile;
  },
};
