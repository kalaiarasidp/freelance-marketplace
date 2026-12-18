/**
 * Users module integration tests — covers requireAuth, requireRole,
 * expired tokens, resource-level ownership, and password hash redaction.
 */
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { User } from './user.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await User.init();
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

describe('requireAuth & expired/invalid tokens (GET /api/users/me)', () => {
  it('returns the authenticated user without password hash', async () => {
    const reg = await request.post('/api/auth/register').send({
      name: 'Carol',
      email: 'carol@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    const { accessToken } = reg.body.data as { accessToken: string };

    const res = await request
      .get('/api/users/me')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('carol@example.com');
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
  });

  it('rejects missing bearer token with 401 UNAUTHORIZED', async () => {
    const res = await request.get('/api/users/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('rejects an expired JWT access token with 401 UNAUTHORIZED', async () => {
    const expiredToken = jwt.sign(
      { sub: new mongoose.Types.ObjectId().toString(), role: 'client' },
      env.JWT_SECRET,
      { expiresIn: -10 },
    );

    const res = await request
      .get('/api/users/me')
      .set('Authorization', `Bearer ${expiredToken}`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
    expect(res.body.message).toBe('Access token expired');
  });

  it('rejects a tampered token with 401 UNAUTHORIZED', async () => {
    const res = await request
      .get('/api/users/me')
      .set('Authorization', 'Bearer eyJhbGciOiJIUzI1NiJ9.fake.payload');
    expect(res.status).toBe(401);
  });
});

describe('requireRole & resource-level ownership', () => {
  it('rejects non-admin role on admin-only GET /api/users with 403 FORBIDDEN', async () => {
    const reg = await request.post('/api/auth/register').send({
      name: 'ClientUser',
      email: 'client@example.com',
      password: 'Password123',
      role: 'client',
    });
    const { accessToken } = reg.body.data as { accessToken: string };

    const res = await request
      .get('/api/users')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('allows admin on GET /api/users and never exposes password hashes', async () => {
    const admin = await User.create({
      name: 'Super Admin',
      email: 'admin@example.com',
      password: 'AdminPassword123',
      role: 'admin',
    });
    const adminToken = jwt.sign(
      { sub: admin._id.toString(), role: 'admin' },
      env.JWT_SECRET,
      { expiresIn: '15m' },
    );

    const res = await request
      .get('/api/users')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.users).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
  });

  it('enforces resource ownership on GET /api/users/:id (owner=200, other=403, admin=200)', async () => {
    const regA = await request.post('/api/auth/register').send({
      name: 'User A',
      email: 'a@example.com',
      password: 'Password123',
      role: 'client',
    });
    const regB = await request.post('/api/auth/register').send({
      name: 'User B',
      email: 'b@example.com',
      password: 'Password123',
      role: 'freelancer',
    });

    const dataA = regA.body.data as { accessToken: string; user: { _id: string } };
    const dataB = regB.body.data as { accessToken: string; user: { _id: string } };

    // Owner can read own record
    const ownRes = await request
      .get(`/api/users/${dataA.user._id}`)
      .set('Authorization', `Bearer ${dataA.accessToken}`);
    expect(ownRes.status).toBe(200);

    // Another user cannot read User B's record
    const crossRes = await request
      .get(`/api/users/${dataB.user._id}`)
      .set('Authorization', `Bearer ${dataA.accessToken}`);
    expect(crossRes.status).toBe(403);
    expect(crossRes.body.code).toBe('FORBIDDEN');

    // Admin can read User B's record
    const admin = await User.create({
      name: 'Admin',
      email: 'admin2@example.com',
      password: 'AdminPassword123',
      role: 'admin',
    });
    const adminToken = jwt.sign(
      { sub: admin._id.toString(), role: 'admin' },
      env.JWT_SECRET,
      { expiresIn: '15m' },
    );
    const adminRes = await request
      .get(`/api/users/${dataB.user._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(JSON.stringify(adminRes.body)).not.toContain('password');
  });
});
