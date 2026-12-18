/**
 * Profile service — enforces role-matching profile shapes, strict owner-only
 * edits, and public-field projections for authenticated viewers.
 */
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertOwnership } from '../../utils/ownership';
import { isMongoDuplicateKeyError } from '../../utils/runInTransaction';
import { MatchingFreelancerInput } from '../matching/matching.scoring';
import { IClientDetails, IFreelancerDetails, IProfile, ProfileType } from './profile.model';
import { profileRepository } from './profile.repository';
import {
  ClientProfileInput,
  FreelancerProfileInput,
  clientProfileBodySchema,
  freelancerProfileBodySchema,
} from './profile.validation';

export interface PublicProfileDto {
  userId: string;
  profileType: ProfileType;
  bio?: string;
  freelancer?: IFreelancerDetails;
  client?: IClientDetails;
  updatedAt: Date;
}

function toPublicProfile(profile: IProfile): PublicProfileDto {
  const dto: PublicProfileDto = {
    userId: profile.userId.toString(),
    profileType: profile.profileType,
    updatedAt: profile.updatedAt,
  };
  if (profile.bio !== undefined) {
    dto.bio = profile.bio;
  }
  if (profile.profileType === 'freelancer' && profile.freelancer) {
    dto.freelancer = {
      skills: profile.freelancer.skills,
      ratePaise: profile.freelancer.ratePaise,
      availability: profile.freelancer.availability,
      weeklyCapacityHours: profile.freelancer.weeklyCapacityHours,
      portfolioLinks: profile.freelancer.portfolioLinks,
      activeWorkloadHours: profile.freelancer.activeWorkloadHours,
      completedContractsCount: profile.freelancer.completedContractsCount,
      avgRating: profile.freelancer.avgRating,
      reviewCount: profile.freelancer.reviewCount,
    };
  }
  if (profile.profileType === 'client' && profile.client) {
    dto.client = {
      companyName: profile.client.companyName,
      companyWebsite: profile.client.companyWebsite,
      industry: profile.client.industry,
      companySize: profile.client.companySize,
      companyDescription: profile.client.companyDescription,
    };
  }
  return dto;
}

export const profileService = {
  async upsertProfile(
    targetUserId: string,
    actor: JwtPayload,
    rawInput: unknown,
  ): Promise<PublicProfileDto> {
    // Only the profile owner may edit (even admins cannot edit someone else's profile).
    assertOwnership(targetUserId, actor, {
      allowAdmin: false,
      message: 'Only the profile owner can edit this profile',
    });

    if (actor.role === 'freelancer') {
      const parsed: FreelancerProfileInput = freelancerProfileBodySchema.parse(rawInput);
      const existing = await profileRepository.findByUserId(targetUserId);
      const payload = {
        userId: targetUserId,
        profileType: 'freelancer' as const,
        bio: parsed.bio,
        freelancer: {
          skills: parsed.skills,
          ratePaise: parsed.ratePaise,
          availability: parsed.availability,
          weeklyCapacityHours: parsed.weeklyCapacityHours,
          portfolioLinks: parsed.portfolioLinks,
          activeWorkloadHours: existing?.freelancer?.activeWorkloadHours ?? 0,
          completedContractsCount: existing?.freelancer?.completedContractsCount ?? 0,
          avgRating: existing?.freelancer?.avgRating ?? 0,
          reviewCount: existing?.freelancer?.reviewCount ?? 0,
        },
      };
      try {
        const saved = await profileRepository.upsertByUserId(payload);
        return toPublicProfile(saved);
      } catch (err) {
        if (isMongoDuplicateKeyError(err)) {
          const saved = await profileRepository.upsertByUserId(payload);
          return toPublicProfile(saved);
        }
        throw err;
      }
    }

    if (actor.role === 'client') {
      const parsed: ClientProfileInput = clientProfileBodySchema.parse(rawInput);
      const saved = await profileRepository.upsertByUserId({
        userId: targetUserId,
        profileType: 'client',
        bio: parsed.bio,
        client: {
          companyName: parsed.companyName,
          companyWebsite: parsed.companyWebsite,
          industry: parsed.industry,
          companySize: parsed.companySize,
          companyDescription: parsed.companyDescription,
        },
      });
      return toPublicProfile(saved);
    }

    throw new HttpError(403, 'Only freelancers and clients have profiles');
  },

  async getPublicProfile(userId: string): Promise<PublicProfileDto> {
    const profile = await profileRepository.findByUserId(userId);
    if (!profile) {
      throw new HttpError(404, 'Profile not found');
    }
    return toPublicProfile(profile);
  },

  async listFreelancerCandidatesForMatching(): Promise<MatchingFreelancerInput[]> {
    const profiles = await profileRepository.findAllFreelancerProfiles();
    const candidates: MatchingFreelancerInput[] = [];

    for (const p of profiles) {
      if (!p.freelancer) continue;
      // Handle both populated { _id, name } and unpopulated ObjectId
      const userObj = p.userId as unknown as
        | { _id?: { toString(): string }; name?: string }
        | { toString(): string };
      const userIdStr =
        typeof userObj === 'object' && userObj !== null && '_id' in userObj && userObj._id
          ? userObj._id.toString()
          : p.userId.toString();
      const name =
        typeof userObj === 'object' && userObj !== null && 'name' in userObj
          ? userObj.name
          : undefined;

      candidates.push({
        userId: userIdStr,
        name,
        skills: p.freelancer.skills,
        ratePaise: p.freelancer.ratePaise,
        availability: p.freelancer.availability,
        weeklyCapacityHours: p.freelancer.weeklyCapacityHours,
        activeWorkloadHours: p.freelancer.activeWorkloadHours,
        completedContractsCount: p.freelancer.completedContractsCount,
        avgRating: p.freelancer.avgRating,
        reviewCount: p.freelancer.reviewCount,
      });
    }

    return candidates;
  },
};
