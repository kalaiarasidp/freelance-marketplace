/**
 * Projects module integration tests — ownership, status/contract rules,
 * search/filters/sorts, and tie-broken cursor pagination (no duplicates or gaps).
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { RefreshToken } from '../auth/refreshToken.model';
import { Contract } from '../contracts/contract.model';
import { User } from '../users/user.model';
import { Project } from './project.model';
import { projectListCache } from './projectListCache';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

const futureDate = (daysAhead: number): string =>
  new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString();

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([User.init(), RefreshToken.init(), Project.init(), Contract.init()]);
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

async function registerUser(email: string, role: 'client' | 'freelancer') {
  const res = await request.post('/api/auth/register').send({
    name: `${role} user`,
    email,
    password: 'Password123',
    role,
  });
  return res.body.data as { accessToken: string; user: { _id: string } };
}

describe('Projects — CRUD, ownership, status rules & contract lock', () => {
  it('allows client to create and blocks freelancer from creating (403)', async () => {
    const client = await registerUser('cl@example.com', 'client');
    const freelancer = await registerUser('fl@example.com', 'freelancer');

    const payload = {
      title: 'Build Real-Time Chat API',
      description: 'Need Socket.IO + Express backend with strict TypeScript and tests.',
      requiredSkills: ['typescript', 'nodejs'],
      category: 'backend-api',
      budgetMinPaise: 500000,
      budgetMaxPaise: 900000,
      deadline: futureDate(14),
    };

    const flRes = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${freelancer.accessToken}`)
      .send(payload);
    expect(flRes.status).toBe(403);

    const clRes = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send(payload);
    expect(clRes.status).toBe(201);
    expect(clRes.body.data.project.status).toBe('open');
  });

  it('enforces owning-client-only on edit, close, and soft delete', async () => {
    const owner = await registerUser('owner@example.com', 'client');
    const otherClient = await registerUser('other@example.com', 'client');

    const created = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'Landing Page Redesign',
        description: 'Redesign our SaaS marketing site using React and Tailwind CSS.',
        requiredSkills: ['react', 'tailwind-css'],
        category: 'web-development',
        budgetMinPaise: 200000,
        budgetMaxPaise: 400000,
        deadline: futureDate(20),
      });
    const projectId = (created.body.data.project as { _id: string })._id;

    // Non-owner blocked with 403 on edit, close, delete
    expect(
      (
        await request
          .patch(`/api/projects/${projectId}`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
          .send({ title: 'Hijacked Title' })
      ).status,
    ).toBe(403);

    expect(
      (
        await request
          .patch(`/api/projects/${projectId}/close`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
      ).status,
    ).toBe(403);

    expect(
      (
        await request
          .delete(`/api/projects/${projectId}`)
          .set('Authorization', `Bearer ${otherClient.accessToken}`)
      ).status,
    ).toBe(403);

    // Owner edits -> 200
    const editRes = await request
      .patch(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Updated Landing Page Redesign' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.project.title).toBe('Updated Landing Page Redesign');

    // Owner closes -> 200, then subsequent edit blocked with 409
    const closeRes = await request
      .patch(`/api/projects/${projectId}/close`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.project.status).toBe('closed');

    const editClosed = await request
      .patch(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Cannot Edit Closed' });
    expect(editClosed.status).toBe(409);

    // Owner soft-deletes -> 200, then GET returns 404
    const delRes = await request
      .delete(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(delRes.status).toBe(200);

    const getAfter = await request
      .get(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(getAfter.status).toBe(404);
  });

  it('blocks edits and deletes once a contract exists on the project (409)', async () => {
    const owner = await registerUser('contract-owner@example.com', 'client');
    const freelancer = await registerUser('contract-fl@example.com', 'freelancer');

    const created = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'API Integration Service',
        description: 'Integrate payment webhooks and ledger sync in Node.js.',
        requiredSkills: ['nodejs', 'mongodb'],
        category: 'backend-api',
        budgetMinPaise: 300000,
        budgetMaxPaise: 600000,
        deadline: futureDate(15),
      });
    const projectId = (created.body.data.project as { _id: string })._id;

    await Contract.create({
      projectId,
      clientId: owner.user._id,
      freelancerId: freelancer.user._id,
      agreedPaise: 450000,
      status: 'active',
    });

    const editRes = await request
      .patch(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Attempted Edit After Contract' });
    expect(editRes.status).toBe(409);
    expect(editRes.body.code).toBe('CONFLICT');

    const delRes = await request
      .delete(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(delRes.status).toBe(409);
  });
});

describe('Projects — search, filters, sorts & stable cursor pagination', () => {
  it('filters by text search, skills, category, budget range, and deadline', async () => {
    const client = await registerUser('search-client@example.com', 'client');

    await Project.create([
      {
        clientId: client.user._id,
        title: 'Kubernetes Cluster Migration',
        description: 'Migrate microservices to EKS with Terraform and Docker.',
        requiredSkills: ['kubernetes', 'docker', 'aws'],
        category: 'devops-cloud',
        budgetMinPaise: 1000000,
        budgetMaxPaise: 2000000,
        deadline: new Date(Date.now() + 5 * 86400_000),
        status: 'open',
      },
      {
        clientId: client.user._id,
        title: 'React Native Mobile App',
        description: 'Build cross-platform iOS and Android fitness tracker.',
        requiredSkills: ['react-native', 'typescript'],
        category: 'mobile-development',
        budgetMinPaise: 300000,
        budgetMaxPaise: 500000,
        deadline: new Date(Date.now() + 30 * 86400_000),
        status: 'open',
      },
      {
        clientId: client.user._id,
        title: 'Kubernetes Monitoring Dashboard',
        description: 'React frontend displaying cluster metrics.',
        requiredSkills: ['react', 'kubernetes'],
        category: 'web-development',
        budgetMinPaise: 400000,
        budgetMaxPaise: 700000,
        deadline: new Date(Date.now() + 10 * 86400_000),
        status: 'open',
      },
    ]);

    // Text search + relevance sort
    const textRes = await request
      .get('/api/projects?q=Kubernetes&sort=relevance')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(textRes.status).toBe(200);
    expect(textRes.body.data).toHaveLength(2);

    // Skill filter
    const skillRes = await request
      .get('/api/projects?skills=react-native')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(skillRes.body.data).toHaveLength(1);
    expect(skillRes.body.data[0].title).toBe('React Native Mobile App');

    // Category filter
    const catRes = await request
      .get('/api/projects?category=devops-cloud')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(catRes.body.data).toHaveLength(1);
    expect(catRes.body.data[0].title).toBe('Kubernetes Cluster Migration');

    // Budget range filter (minBudgetPaise >= 1,500,000 matches only K8s cluster)
    const budgetRes = await request
      .get('/api/projects?minBudgetPaise=1500000')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(budgetRes.body.data).toHaveLength(1);
    expect(budgetRes.body.data[0].title).toBe('Kubernetes Cluster Migration');

    // Max budget filter (maxBudgetPaise <= 350,000 matches only Mobile App)
    const maxBudgetRes = await request
      .get('/api/projects?maxBudgetPaise=350000')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(maxBudgetRes.body.data).toHaveLength(1);
    expect(maxBudgetRes.body.data[0].title).toBe('React Native Mobile App');

    // Deadline filter (before 12 days from now -> 2 projects)
    const deadlineCutoff = futureDate(12);
    const dlRes = await request
      .get(`/api/projects?deadlineBefore=${encodeURIComponent(deadlineCutoff)}`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(dlRes.body.data).toHaveLength(2);

    // Budget sort descending
    const sortBudget = await request
      .get('/api/projects?sort=budget')
      .set('Authorization', `Bearer ${client.accessToken}`);
    const maxes = (sortBudget.body.data as Array<{ budgetMaxPaise: number }>).map(
      (p) => p.budgetMaxPaise,
    );
    expect(maxes).toEqual([2000000, 700000, 500000]);
  });

  it('paginates with identical timestamps/budgets without duplicates or gaps', async () => {
    const client = await registerUser('page-client@example.com', 'client');
    const sharedTimestamp = new Date('2026-11-26T00:00:00.000Z');

    // Insert 7 projects with the EXACT SAME createdAt and budgetMaxPaise to force tie-breaking!
    const docs = Array.from({ length: 7 }, (_, i) => ({
      clientId: client.user._id,
      title: `Tie Project #${i + 1}`,
      description: 'Identical timestamp and budget to test deterministic tie-broken cursor.',
      requiredSkills: ['typescript'],
      category: 'backend-api',
      budgetMinPaise: 100000,
      budgetMaxPaise: 500000,
      deadline: new Date(Date.now() + 15 * 86400_000),
      status: 'open',
      createdAt: sharedTimestamp,
      updatedAt: sharedTimestamp,
    }));
    const inserted = await Project.collection.insertMany(docs);
    const expectedIds = new Set(Object.values(inserted.insertedIds).map((id) => id.toString()));

    for (const sortMode of ['newest', 'budget'] as const) {
      const seenIds: string[] = [];
      let cursor: string | null = null;
      let pages = 0;

      do {
        const url = cursor
          ? `/api/projects?sort=${sortMode}&limit=3&cursor=${encodeURIComponent(cursor)}`
          : `/api/projects?sort=${sortMode}&limit=3`;
        const res = await request
          .get(url)
          .set('Authorization', `Bearer ${client.accessToken}`);
        expect(res.status).toBe(200);

        const batch = res.body.data as Array<{ _id: string }>;
        seenIds.push(...batch.map((p) => p._id));
        cursor = (res.body.pagination as { nextCursor: string | null }).nextCursor;
        pages++;
      } while (cursor !== null);

      expect(pages).toBe(3); // 3 + 3 + 1 = 7
      expect(seenIds).toHaveLength(7);
      expect(new Set(seenIds)).toEqual(expectedIds); // zero duplicates, zero gaps!
    }
  });
});

describe('Projects — lru-cache hit & mutation invalidation', () => {
  it('caches hot listing queries across normalized keys and invalidates on create/edit/close/delete', async () => {
    const client = await registerUser('cache-client@example.com', 'client');

    const created = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({
        title: 'Cached GraphQL Gateway',
        description: 'Build an API gateway using TypeScript, React, and Node.js.',
        requiredSkills: ['typescript', 'nodejs'],
        category: 'backend-api',
        budgetMinPaise: 300000,
        budgetMaxPaise: 600000,
        deadline: futureDate(14),
      });
    expect(created.status).toBe(201);
    const projectId = (created.body.data.project as { _id: string })._id;

    projectListCache.invalidate();
    projectListCache.resetStats();

    // 1. Cold query -> cache miss
    const first = await request
      .get('/api/projects?category=backend-api&skills=typescript,nodejs&sort=newest')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(first.status).toBe(200);
    expect(first.body.data).toHaveLength(1);
    expect(projectListCache.getStats().misses).toBe(1);
    expect(projectListCache.getStats().hits).toBe(0);

    // 2. Same query with reordered skills -> canonical key hits cache!
    const second = await request
      .get('/api/projects?category=backend-api&skills=nodejs,typescript&sort=newest')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(second.status).toBe(200);
    expect(projectListCache.getStats().hits).toBe(1);

    // 3. Edit invalidates cache -> fresh title returned immediately
    const edited = await request
      .patch(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({ title: 'Updated GraphQL Gateway' });
    expect(edited.status).toBe(200);

    const afterEdit = await request
      .get('/api/projects?category=backend-api&skills=typescript,nodejs&sort=newest')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(afterEdit.status).toBe(200);
    expect(afterEdit.body.data[0].title).toBe('Updated GraphQL Gateway');
    expect(projectListCache.getStats().misses).toBe(2);

    // 4. Close invalidates cache -> closed project disappears from default open listing
    const closed = await request
      .patch(`/api/projects/${projectId}/close`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(closed.status).toBe(200);

    const afterClose = await request
      .get('/api/projects?category=backend-api&skills=typescript,nodejs&sort=newest')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(afterClose.status).toBe(200);
    expect(afterClose.body.data).toHaveLength(0);

    // 5. Create another open project & soft delete it -> both invalidate cache
    const created2 = await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${client.accessToken}`)
      .send({
        title: 'Temporary Microservice',
        description: 'Project to verify soft delete cache invalidation cleanly.',
        requiredSkills: ['typescript'],
        category: 'backend-api',
        budgetMinPaise: 200000,
        budgetMaxPaise: 400000,
        deadline: futureDate(10),
      });
    const project2Id = (created2.body.data.project as { _id: string })._id;

    const listed2 = await request
      .get('/api/projects?category=backend-api&sort=newest')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(listed2.body.data).toHaveLength(1);

    const deleted = await request
      .delete(`/api/projects/${project2Id}`)
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(deleted.status).toBe(200);

    const afterDelete = await request
      .get('/api/projects?category=backend-api&sort=newest')
      .set('Authorization', `Bearer ${client.accessToken}`);
    expect(afterDelete.body.data).toHaveLength(0);
  });

  it('lists only the authenticated client projects on GET /api/projects/mine and blocks freelancers (403)', async () => {
    const clientA = await registerUser('mine-a@example.com', 'client');
    const clientB = await registerUser('mine-b@example.com', 'client');
    const freelancer = await registerUser('mine-fl@example.com', 'freelancer');

    await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${clientA.accessToken}`)
      .send({
        title: 'Client A Project',
        description: 'Owned exclusively by client A for /mine check.',
        requiredSkills: ['typescript'],
        category: 'backend-api',
        budgetMinPaise: 200000,
        budgetMaxPaise: 400000,
        deadline: futureDate(10),
      });

    await request
      .post('/api/projects')
      .set('Authorization', `Bearer ${clientB.accessToken}`)
      .send({
        title: 'Client B Project',
        description: 'Owned by client B, must not leak to client A.',
        requiredSkills: ['react'],
        category: 'web-development',
        budgetMinPaise: 200000,
        budgetMaxPaise: 400000,
        deadline: futureDate(10),
      });

    const flRes = await request
      .get('/api/projects/mine')
      .set('Authorization', `Bearer ${freelancer.accessToken}`);
    expect(flRes.status).toBe(403);

    const aRes = await request
      .get('/api/projects/mine')
      .set('Authorization', `Bearer ${clientA.accessToken}`);
    expect(aRes.status).toBe(200);
    expect(aRes.body.data.projects).toHaveLength(1);
    expect(aRes.body.data.projects[0].title).toBe('Client A Project');
  });
});
