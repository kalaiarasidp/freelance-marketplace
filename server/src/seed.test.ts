/**
 * Deterministic & idempotent seed verification tests.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SKILL_GROUPS } from './constants/skills';
import { Contract } from './modules/contracts/contract.model';
import { Gig } from './modules/gigs/gig.model';
import { Profile } from './modules/profiles/profile.model';
import { Project } from './modules/projects/project.model';
import { Review } from './modules/reviews/review.model';
import { User } from './modules/users/user.model';
import { DEMO_ACCOUNTS, seedDatabase } from './seed';

let replset: MongoMemoryReplSet;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await replset.stop();
});

describe('Deterministic idempotent seedDatabase()', () => {
  it('creates exact deterministic counts and is safe to rerun without duplicates', async () => {
    const smallRun = {
      freelancers: 15,
      clients: 4,
      projects: 50,
      completedContracts: 8,
    };

    const first = await seedDatabase(smallRun);
    expect(first).toEqual({
      users: 15 + 4 + 3,
      profiles: 15 + 4 + 2,
      projects: 50,
      contracts: 8,
      reviews: 8,
    });

    const firstProjectTitles = (
      await Project.find().sort({ _id: 1 }).select('title budgetMinPaise')
    ).map((p) => `${p.title}:${p.budgetMinPaise}`);

    // Rerun the seed — must be idempotent (same exact DB counts and documents)
    await seedDatabase(smallRun);

    expect(await User.countDocuments()).toBe(22);
    expect(await Profile.countDocuments()).toBe(21);
    expect(await Project.countDocuments()).toBe(50);
    expect(await Contract.countDocuments()).toBe(8);
    expect(await Gig.countDocuments()).toBe(6);
    expect(await Gig.countDocuments({ category: 'graphic-design' })).toBe(1);
    for (const project of await Project.find()) {
      expect(project.title).not.toMatch(/#\d+/);
      expect(SKILL_GROUPS[project.category].skills).toEqual(expect.arrayContaining(project.requiredSkills));
    }
    expect(await Profile.countDocuments({ 'freelancer.skills': 'illustration' })).toBeGreaterThan(0);
    expect(await Review.countDocuments()).toBe(8);

    const secondProjectTitles = (
      await Project.find().sort({ _id: 1 }).select('title budgetMinPaise')
    ).map((p) => `${p.title}:${p.budgetMinPaise}`);
    expect(secondProjectTitles).toEqual(firstProjectTitles);

    // Demo accounts exist and password hashes verify
    const demoClient = await User.findOne({ email: DEMO_ACCOUNTS.client.email }).select(
      '+password',
    );
    expect(demoClient).not.toBeNull();
    expect(await demoClient!.comparePassword(DEMO_ACCOUNTS.client.password)).toBe(true);
  });
});
