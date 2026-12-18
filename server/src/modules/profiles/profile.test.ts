/**
 * Profiles module integration tests — ownership, normalized skills, paise integers,
 * and authenticated public visibility.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { RefreshToken } from '../auth/refreshToken.model';
import { User } from '../users/user.model';
import { Profile } from './profile.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([User.init(), RefreshToken.init(), Profile.init()]);
  request = supertest(createApp({ authRateLimitMax: 100 }));
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await replset.stop();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key]!.deleteMany({});
  }
});

async function registerUser(email: string, role: 'freelancer' | 'client') {
  const res = await request.post('/api/auth/register').send({
    name: `${role} User`,
    email,
    password: 'Password123',
    role,
  });
  return res.body.data as { accessToken: string; user: { _id: string } };
}

describe('Profiles — creation, normalized skills & public viewing', () => {
  it('allows freelancer to save profile with normalized skills and paise rate', async () => {
    const freelancer = await registerUser('fl1@example.com', 'freelancer');

    const res = await request
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send({
        bio: 'Senior TS engineer',
        skills: ['typescript', 'react', 'typescript'],
        ratePaise: 250000,
        availability: 'available',
        weeklyCapacityHours: 35,
        portfolioLinks: ['https://github.com/fl1'],
      });

    expect(res.status).toBe(200);
    expect(res.body.data.profile.profileType).toBe('freelancer');
    expect(res.body.data.profile.freelancer.skills).toEqual(['typescript', 'react']);
    expect(res.body.data.profile.freelancer.ratePaise).toBe(250000);
  });

  it('rejects free-text skills not in ALLOWED_SKILLS and rejects float paise rates', async () => {
    const freelancer = await registerUser('fl2@example.com', 'freelancer');

    const badSkill = await request
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send({
        skills: ['MadeUpSkillFramework'],
        ratePaise: 100000,
        availability: 'available',
        weeklyCapacityHours: 20,
      });
    expect(badSkill.status).toBe(400);
    expect(badSkill.body.code).toBe('VALIDATION_ERROR');

    const floatRate = await request
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send({
        skills: ['react'],
        ratePaise: 100.5,
        availability: 'available',
        weeklyCapacityHours: 20,
      });
    expect(floatRate.status).toBe(400);
  });

  it('allows client to save company details and any authenticated user to view public fields', async () => {
    const client = await registerUser('cl1@example.com', 'client');
    const freelancer = await registerUser('fl3@example.com', 'freelancer');

    await request
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({
        companyName: 'Acme Studio',
        companyWebsite: 'https://acme.example.com',
        industry: 'SaaS',
        companySize: '11-50',
        companyDescription: 'Building dev tools',
      });

    // Inject privateNotes directly in DB to verify public projection excludes it
    await Profile.updateOne({ userId: client.user._id }, { $set: { privateNotes: 'SECRET_NOTE' } });

    const viewRes = await request
      .get(`/api/profiles/${client.user._id}`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`);

    expect(viewRes.status).toBe(200);
    expect(viewRes.body.data.profile.client.companyName).toBe('Acme Studio');
    expect(JSON.stringify(viewRes.body)).not.toContain('SECRET_NOTE');
  });

  it('blocks unauthenticated viewing with 401 UNAUTHORIZED', async () => {
    const client = await registerUser('cl2@example.com', 'client');
    const res = await request.get(`/api/profiles/${client.user._id}`);
    expect(res.status).toBe(401);
  });
});

describe('Profiles — ownership enforcement', () => {
  it('allows the owner to PATCH /api/profiles/:userId and blocks another user with 403', async () => {
    const owner = await registerUser('owner@example.com', 'freelancer');
    const attacker = await registerUser('attacker@example.com', 'freelancer');

    const payload = {
      skills: ['nodejs', 'mongodb'],
      ratePaise: 180000,
      availability: 'available',
      weeklyCapacityHours: 40,
      portfolioLinks: ['https://example.com/work'],
    };

    const ownRes = await request
      .patch(`/api/profiles/${owner.user._id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(payload);
    expect(ownRes.status).toBe(200);

    const attackRes = await request
      .patch(`/api/profiles/${owner.user._id}`)
      .set('Authorization', `Bearer ${attacker.accessToken}`)
      .send({ ...payload, ratePaise: 100 });
    expect(attackRes.status).toBe(403);
    expect(attackRes.body.code).toBe('FORBIDDEN');
  });
});
