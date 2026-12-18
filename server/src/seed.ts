/**
 * Deterministic, idempotent seed script for local development.
 *
 * Generates (with fixed PRNG seed 20261126):
 *   - 3 fixed demo accounts (client, freelancer, admin) — LOCAL DEV ONLY
 *   - 500 freelancers with varied normalized skills, paise rates, availability,
 *     weekly capacity hours, workload, and contract/review history
 *   - 50 clients with company details
 *   - 10,000 projects across categories, budgets, deadlines, and statuses
 *   - 200 completed contracts + 200 reviews
 *
 * Run via: `npm run seed --workspace=server` (or `cd server && npm run seed`)
 */
import bcrypt from 'bcryptjs';
import { Collection, Types } from 'mongoose';
import { connectDB, disconnectDB } from './config/db';
import { env } from './config/env';
import {
  ALLOWED_CATEGORIES,
  SKILL_GROUPS,
  AllowedCategory,
  AllowedSkill,
} from './constants/skills';
import { demoBrief } from './demoBriefs';
import { Contract } from './modules/contracts/contract.model';
import { Gig } from './modules/gigs/gig.model';
import {
  AvailabilityStatus,
  CompanySize,
  Profile,
} from './modules/profiles/profile.model';
import { Project, ProjectStatus } from './modules/projects/project.model';
import { Review } from './modules/reviews/review.model';
import { User } from './modules/users/user.model';

export const DEMO_ACCOUNTS = {
  client: {
    email: 'demo-client@skillbridge.local',
    password: 'DemoClient123!',
    name: 'Priya Anand',
    role: 'client' as const,
  },
  freelancer: {
    email: 'demo-freelancer@skillbridge.local',
    password: 'DemoFreelancer123!',
    name: 'Aman Shah',
    role: 'freelancer' as const,
  },
  admin: {
    email: 'demo-admin@skillbridge.local',
    password: 'DemoAdmin123!',
    name: 'Riya Kumar',
    role: 'admin' as const,
  },
} as const;

export interface SeedCounts {
  freelancers: number;
  clients: number;
  projects: number;
  completedContracts: number;
  seed?: number;
}

const DEFAULT_COUNTS: SeedCounts = {
  freelancers: 500,
  clients: 50,
  projects: 10_000,
  completedContracts: 200,
  seed: 20261126,
};

const BASE_EPOCH_MS = Math.floor(Date.now() / 86_400_000) * 86_400_000;

/** Mulberry32 deterministic PRNG. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pickOne<T>(rng: () => number, items: ReadonlyArray<T>): T {
  return items[Math.floor(rng() * items.length)]!;
}

function pickUnique<T>(rng: () => number, items: ReadonlyArray<T>, count: number): T[] {
  const pool = [...items];
  const chosen: T[] = [];
  const limit = Math.min(count, pool.length);
  for (let i = 0; i < limit; i++) {
    const idx = Math.floor(rng() * pool.length);
    chosen.push(pool[idx]!);
    pool.splice(idx, 1);
  }
  return chosen;
}

function makeObjectId(namespace: number, index: number): Types.ObjectId {
  const hex =
    namespace.toString(16).padStart(8, '0') + index.toString(16).padStart(16, '0');
  return new Types.ObjectId(hex);
}

async function bulkUpsert(
  collection: Collection,
  docs: Array<Record<string, unknown> & { _id: Types.ObjectId }>,
  chunkSize = 2000,
): Promise<void> {
  for (let i = 0; i < docs.length; i += chunkSize) {
    const slice = docs.slice(i, i + chunkSize);
    const ops = slice.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: { $setOnInsert: doc },
        upsert: true,
      },
    }));
    await collection.bulkWrite(ops, { ordered: false });
  }
}

const INDUSTRIES = ['Publishing', 'Hospitality', 'Education', 'Design', 'Retail', 'Technology'];
const FIRST_NAMES = ['Mira', 'Kabir', 'Diya', 'Ravi', 'Leela', 'Sara', 'Anil', 'Meera', 'Kiran', 'Zoya',
  'Isha', 'Hari', 'Asha', 'Neel', 'Tara', 'Arjun', 'Dev', 'Sana', 'Nila', 'Aarav'];
const LAST_NAMES = ['Nair', 'Mehta', 'Rao', 'Kapoor', 'Iyer', 'Shah', 'Thomas', 'Patel', 'Khan', 'Das',
  'Sen', 'Menon', 'Reddy', 'Singh', 'Kumar', 'Roy', 'Jain', 'Bose', 'Gupta', 'Malik', 'Gill', 'Joseph',
  'Joshi', 'Verma', 'Naidu'];

function sampleName(index: number) {
  return FIRST_NAMES[index % FIRST_NAMES.length] + ' ' +
    LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length];
}

const COMPANY_SIZES: ReadonlyArray<CompanySize> = ['solo', '2-10', '11-50', '51-200', '200+'];
const AVAILABILITIES: ReadonlyArray<AvailabilityStatus> = [
  'available',
  'available',
  'busy',
  'unavailable',
];

export async function seedDatabase(overrides: Partial<SeedCounts> = {}): Promise<{
  users: number;
  profiles: number;
  projects: number;
  contracts: number;
  reviews: number;
}> {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to run seed script when NODE_ENV=production');
  }

  const cfg: SeedCounts = { ...DEFAULT_COUNTS, ...overrides };
  const rng = createRng(cfg.seed ?? 20261126);

  // Hash passwords once up front so bulk inserts stay fast (<2s for 10k+ docs).
  const [seedPassHash, demoClientHash, demoFlHash, demoAdminHash] = await Promise.all([
    bcrypt.hash('SeedPass123!', 10),
    bcrypt.hash(DEMO_ACCOUNTS.client.password, 10),
    bcrypt.hash(DEMO_ACCOUNTS.freelancer.password, 10),
    bcrypt.hash(DEMO_ACCOUNTS.admin.password, 10),
  ]);

  const users: Array<Record<string, unknown> & { _id: Types.ObjectId }> = [];
  const profiles: Array<Record<string, unknown> & { _id: Types.ObjectId }> = [];

  // 1. Fixed demo accounts (IDs 1..3 in namespace 1)
  const demoClientId = makeObjectId(1, 1);
  const demoFlId = makeObjectId(1, 2);
  const demoAdminId = makeObjectId(1, 3);
  const demoTime = new Date(BASE_EPOCH_MS);

  users.push(
    {
      _id: demoClientId,
      name: DEMO_ACCOUNTS.client.name,
      email: DEMO_ACCOUNTS.client.email,
      password: demoClientHash,
      role: 'client',
      walletPaise: 5_000_000,
      createdAt: demoTime,
      updatedAt: demoTime,
    },
    {
      _id: demoFlId,
      name: DEMO_ACCOUNTS.freelancer.name,
      email: DEMO_ACCOUNTS.freelancer.email,
      password: demoFlHash,
      role: 'freelancer',
      walletPaise: 250_000,
      createdAt: demoTime,
      updatedAt: demoTime,
    },
    {
      _id: demoAdminId,
      name: DEMO_ACCOUNTS.admin.name,
      email: DEMO_ACCOUNTS.admin.email,
      password: demoAdminHash,
      role: 'admin',
      walletPaise: 0,
      createdAt: demoTime,
      updatedAt: demoTime,
    },
  );

  profiles.push(
    {
      _id: makeObjectId(2, 1),
      userId: demoClientId,
      profileType: 'client',
      bio: 'I run a small studio that makes books and prints with local artists.',
      client: {
        companyName: 'Ink & Clay',
        companyWebsite: 'https://demo.skillbridge.local',
        industry: 'Publishing',
        companySize: '11-50',
        companyDescription: 'We work with illustrators, writers and developers on new releases.',
      },
      createdAt: demoTime,
      updatedAt: demoTime,
    },
    {
      _id: makeObjectId(2, 2),
      userId: demoFlId,
      profileType: 'freelancer',
      bio: 'I build booking pages and online shops for small businesses.',
      freelancer: {
        skills: ['typescript', 'react', 'nodejs', 'mongodb'],
        ratePaise: 200_000,
        availability: 'available',
        weeklyCapacityHours: 35,
        portfolioLinks: ['https://github.com/demo-freelancer'],
        activeWorkloadHours: 10,
        completedContractsCount: 4,
        avgRating: 4.8,
        reviewCount: 4,
      },
      createdAt: demoTime,
      updatedAt: demoTime,
    },
  );

  // 2. Seeded Freelancers & Clients
  const freelancerIds: Types.ObjectId[] = [];
  const clientIds: Types.ObjectId[] = [demoClientId];

  // Track freelancer stats so completed contracts & reviews sync back into profile history.
  const freelancerStats = new Map<
    string,
    { completedContractsCount: number; ratingSum: number; reviewCount: number }
  >();

  const freelancerPendingProfiles: Array<{
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    name: string;
    skills: AllowedSkill[];
    category: AllowedCategory;
    ratePaise: number;
    availability: AvailabilityStatus;
    weeklyCapacityHours: number;
    activeWorkloadHours: number;
    portfolioLinks: string[];
    createdAt: Date;
  }> = [];

  for (let i = 1; i <= cfg.freelancers; i++) {
    const userId = makeObjectId(1, 100 + i);
    const createdAt = new Date(BASE_EPOCH_MS - randInt(rng, 1, 90) * 86_400_000);
    freelancerIds.push(userId);
    freelancerStats.set(userId.toString(), {
      completedContractsCount: 0,
      ratingSum: 0,
      reviewCount: 0,
    });

    users.push({
      _id: userId,
      name: sampleName(i - 1),
      email: `freelancer-${String(i).padStart(4, '0')}@skillbridge.local`,
      password: seedPassHash,
      role: 'freelancer',
      walletPaise: randInt(rng, 0, 50) * 10_000,
      createdAt,
      updatedAt: createdAt,
    });

    const weeklyCapacityHours = randInt(rng, 2, 10) * 5; // 10..50
    const availability = pickOne(rng, AVAILABILITIES);
    const activeWorkloadHours =
      availability === 'unavailable'
        ? weeklyCapacityHours
        : availability === 'busy'
          ? Math.max(5, weeklyCapacityHours - 5)
          : randInt(rng, 0, Math.floor(weeklyCapacityHours / 2));

    const category = ALLOWED_CATEGORIES[(i - 1) % ALLOWED_CATEGORIES.length]!;
    const skills = i <= ALLOWED_CATEGORIES.length
      ? [...SKILL_GROUPS[category].skills]
      : pickUnique<AllowedSkill>(rng, SKILL_GROUPS[category].skills, randInt(rng, 3, 6));
    freelancerPendingProfiles.push({
      _id: makeObjectId(2, 100 + i),
      userId,
      name: sampleName(i - 1),
      category,
      skills,
      ratePaise: randInt(rng, 5, 50) * 10_000, // ₹500–₹5,000/hr in paise
      availability,
      weeklyCapacityHours,
      activeWorkloadHours,
      portfolioLinks: [`https://portfolio.skillbridge.local/u/${i}`],
      createdAt,
    });
  }

  for (let i = 1; i <= cfg.clients; i++) {
    const userId = makeObjectId(1, 2000 + i);
    const createdAt = new Date(BASE_EPOCH_MS - randInt(rng, 1, 90) * 86_400_000);
    clientIds.push(userId);

    users.push({
      _id: userId,
      name: sampleName(i + 43),
      email: `client-${String(i).padStart(3, '0')}@skillbridge.local`,
      password: seedPassHash,
      role: 'client',
      walletPaise: randInt(rng, 10, 200) * 100_000,
      createdAt,
      updatedAt: createdAt,
    });

    profiles.push({
      _id: makeObjectId(2, 2000 + i),
      userId,
      profileType: 'client',
      bio: 'I work with independent specialists on our community projects.',
      client: {
        companyName: `VentureWorks ${i} Pvt Ltd`,
        companyWebsite: `https://company-${i}.skillbridge.local`,
        industry: pickOne(rng, INDUSTRIES),
        companySize: pickOne(rng, COMPANY_SIZES),
        companyDescription: 'Our team organises events and workshops for local families.',
      },
      createdAt,
      updatedAt: createdAt,
    });
  }

  // 3. 10,000 Projects
  const projects: Array<Record<string, unknown> & { _id: Types.ObjectId }> = [];
  const completedProjectCount = Math.min(cfg.completedContracts, cfg.projects);

  const briefCounts = new Map<AllowedCategory, number>();
  for (let i = 1; i <= cfg.projects; i++) {
    const projectId = makeObjectId(3, i);
    const clientId = pickOne(rng, clientIds);
    const category: AllowedCategory = pickOne(rng, ALLOWED_CATEGORIES);
    const index = briefCounts.get(category) ?? 0;
    briefCounts.set(category, index + 1);
    const budgetMinPaise = randInt(rng, 5, 100) * 10_000;
    const budgetMaxPaise = budgetMinPaise + randInt(rng, 5, 80) * 10_000;
    const createdAt = new Date(BASE_EPOCH_MS - randInt(rng, 0, 120) * 3_600_000);
    const deadline = new Date(BASE_EPOCH_MS + randInt(rng, 5, 90) * 86_400_000);

    const status: ProjectStatus =
      i <= completedProjectCount
        ? 'completed'
        : rng() < 0.1
          ? 'closed'
          : 'open';

    projects.push({
      _id: projectId,
      clientId,
      ...demoBrief(category, index),
      category,
      budgetMinPaise,
      budgetMaxPaise,
      deadline,
      status,
      deletedAt: null,
      createdAt,
      updatedAt: createdAt,
    });
  }

  // 4. Completed Contracts & Reviews
  const contracts: Array<Record<string, unknown> & { _id: Types.ObjectId }> = [];
  const reviews: Array<Record<string, unknown> & { _id: Types.ObjectId }> = [];

  for (let i = 1; i <= completedProjectCount; i++) {
    const project = projects[i - 1]!;
    const freelancerId = pickOne(rng, freelancerIds);
    const contractId = makeObjectId(4, i);
    const reviewId = makeObjectId(5, i);
    const completedAt = new Date(BASE_EPOCH_MS - randInt(rng, 1, 30) * 86_400_000);
    const rating = randInt(rng, 3, 5);

    contracts.push({
      _id: contractId,
      projectId: project._id,
      clientId: project['clientId'],
      freelancerId,
      agreedPaise: project['budgetMinPaise'],
      status: 'completed',
      completedAt,
      createdAt: completedAt,
      updatedAt: completedAt,
    });

    reviews.push({
      _id: reviewId,
      contractId,
      projectId: project._id,
      reviewerId: project['clientId'],
      revieweeId: freelancerId,
      rating,
      comment: rating === 5 ? 'The first draft was spot on. I would happily work together again.'
        : rating === 4 ? 'Good communication and a thoughtful handover.' : 'It took a few revisions, but we got there.',
      createdAt: completedAt,
      updatedAt: completedAt,
    });

    const stats = freelancerStats.get(freelancerId.toString());
    if (stats) {
      stats.completedContractsCount += 1;
      stats.ratingSum += rating;
      stats.reviewCount += 1;
    }
  }

  // Merge computed history back into freelancer profiles
  for (const fp of freelancerPendingProfiles) {
    const stats = freelancerStats.get(fp.userId.toString())!;
    const avgRating =
      stats.reviewCount > 0
        ? Math.round((stats.ratingSum / stats.reviewCount) * 10) / 10
        : 0;

    profiles.push({
      _id: fp._id,
      userId: fp.userId,
      profileType: 'freelancer',
      bio: `I work in ${SKILL_GROUPS[fp.category].label.toLowerCase()}. I like to share a first draft early so we can shape it together.`,
      freelancer: {
        skills: fp.skills,
        ratePaise: fp.ratePaise,
        availability: fp.availability,
        weeklyCapacityHours: fp.weeklyCapacityHours,
        portfolioLinks: fp.portfolioLinks,
        activeWorkloadHours: fp.activeWorkloadHours,
        completedContractsCount: stats.completedContractsCount,
        avgRating,
        reviewCount: stats.reviewCount,
      },
      createdAt: fp.createdAt,
      updatedAt: fp.createdAt,
    });
  }

  // Ensure indexes exist before/alongside bulk inserts
  await Promise.all([
    User.init(),
    Gig.init(),
    Profile.init(),
    Project.init(),
    Contract.init(),
    Review.init(),
  ]);

  await bulkUpsert(User.collection, users);
  await bulkUpsert(Profile.collection, profiles);
  const demoGigs = [
    {
      title: 'Build a responsive React landing page',
      description: 'A responsive page with a contact form, mobile navigation and a production build.',
      category: 'web-development', pricePaise: 850000, deliveryDays: 5,
    },
    {
      title: 'Create a TypeScript REST API',
      description: 'Three Express endpoints with request validation, MongoDB persistence and API tests.',
      category: 'backend-api', pricePaise: 1200000, deliveryDays: 7,
    },
    {
      title: 'Test your checkout flow in Chromium',
      description: 'A Playwright test for your checkout flow with a repeatable setup and a test report.',
      category: 'qa-testing', pricePaise: 450000, deliveryDays: 3,
    },
    {
      title: 'Polish your About page in your own voice',
      description: 'Send me a rough draft of up to 800 words. I’ll return a clean copy and a version with my edits explained.',
      category: 'writing-translation', pricePaise: 240000, deliveryDays: 2,
    },
    {
      title: 'Draw a custom portrait of your pet',
      description: 'Share two favourite photos and I’ll turn them into a printable illustration with a hand-lettered name.',
      category: 'graphic-design', pricePaise: 350000, deliveryDays: 4,
    },
    {
      title: 'Turn your podcast into three short clips',
      description: 'I’ll pick three moments from a 30-minute interview and deliver vertical videos with captions.',
      category: 'video-audio', pricePaise: 480000, deliveryDays: 3,
    },
  ];
  await bulkUpsert(Gig.collection, demoGigs.map((gig, index) => {
    const seller = index < 3 ? undefined : freelancerPendingProfiles.find(fp => fp.category === gig.category);
    return {
      ...gig, _id: makeObjectId(6, index + 1), freelancerId: seller?.userId ?? demoFlId,
      seller: seller?.name ?? DEMO_ACCOUNTS.freelancer.name,
      active: true, revision: 1, orderCount: 0,
      createdAt: demoTime, updatedAt: demoTime,
    };
  }));
  await bulkUpsert(Project.collection, projects);
  await bulkUpsert(Contract.collection, contracts);
  await bulkUpsert(Review.collection, reviews);

  return {
    users: users.length,
    profiles: profiles.length,
    projects: projects.length,
    contracts: contracts.length,
    reviews: reviews.length,
  };
}

async function main(): Promise<void> {
  const start = Date.now();
  await connectDB();
  try {
    const summary = await seedDatabase();
    const elapsedMs = Date.now() - start;
    process.stdout.write(`Seed complete in ${elapsedMs}ms. ${JSON.stringify(summary)}\n`);
    process.stdout.write('See the README for local demo accounts.\n');
  } finally {
    await disconnectDB();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('❌ Seed failed:', err);
    process.exit(1);
  });
}
