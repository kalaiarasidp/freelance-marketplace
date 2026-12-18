/**
 * Auth module integration tests (MongoMemoryReplSet so transactions run).
 */
import { createHash } from 'crypto';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { User } from '../users/user.model';
import { RefreshToken } from './refreshToken.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

function extractRefreshCookie(setCookieHeader: string | string[] | undefined): {
  rawHeader: string;
  cookiePair: string;
  tokenValue: string;
} {
  const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader ?? ''];
  const rawHeader = cookies.find((c) => c.startsWith('refreshToken=')) ?? '';
  const cookiePair = rawHeader.split(';')[0] ?? '';
  const tokenValue = cookiePair.replace('refreshToken=', '');
  return { rawHeader, cookiePair, tokenValue };
}

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await User.init();
  await RefreshToken.init();
  // Use a higher limit for the functional test app so normal tests don't hit 429;
  // rate-limiting tests spin up a dedicated default createApp().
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

describe('POST /api/auth/register', () => {
  const valid = {
    name: 'Alice Dev',
    email: 'alice@example.com',
    password: 'SecurePass123',
    role: 'freelancer',
  };

  it('creates a user, issues a 15m JWT access token, sets secure httpOnly cookie, and hides password hash', async () => {
    const res = await request.post('/api/auth/register').send(valid);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.headers['x-request-id']).toBeDefined();

    const { accessToken, user } = res.body.data as {
      accessToken: string;
      user: Record<string, unknown>;
    };
    expect(accessToken).toBeDefined();

    const decoded = jwt.verify(accessToken, env.JWT_SECRET) as {
      sub: string;
      role: string;
      iat: number;
      exp: number;
    };
    expect(decoded.role).toBe('freelancer');
    expect(decoded.exp - decoded.iat).toBe(15 * 60); // 15-minute access token

    // Password hash must NEVER appear in any response
    expect(user['password']).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);

    // Refresh cookie attributes
    const { rawHeader, tokenValue } = extractRefreshCookie(res.headers['set-cookie']);
    expect(tokenValue.length).toBeGreaterThan(20);
    expect(rawHeader).toContain('HttpOnly');
    expect(rawHeader).toContain('Secure');
    expect(rawHeader).toContain('SameSite=Strict');

    // Stored hashed (SHA-256) in refreshTokens collection, never raw
    const expectedHash = createHash('sha256').update(tokenValue).digest('hex');
    const stored = await RefreshToken.findOne({ tokenHash: expectedHash });
    expect(stored).not.toBeNull();
    const rawMatch = await RefreshToken.findOne({ tokenHash: tokenValue });
    expect(rawMatch).toBeNull();
  });

  it('rejects duplicate email with 409 CONFLICT', async () => {
    await request.post('/api/auth/register').send(valid);
    const res = await request.post('/api/auth/register').send(valid);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONFLICT');
  });

  it('never allows self-assigning admin role (400 VALIDATION_ERROR)', async () => {
    const res = await request
      .post('/api/auth/register')
      .send({ ...valid, role: 'admin' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/auth/login', () => {
  const creds = { email: 'bob@example.com', password: 'Password123' };

  it('returns 15m access token, sets cookie, and omits password hash', async () => {
    await request.post('/api/auth/register').send({ name: 'Bob', ...creds, role: 'client' });
    const res = await request.post('/api/auth/login').send(creds);

    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeDefined();
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
    const { tokenValue } = extractRefreshCookie(res.headers['set-cookie']);
    expect(tokenValue.length).toBeGreaterThan(20);
  });

  it('rejects wrong password with 401 UNAUTHORIZED', async () => {
    await request.post('/api/auth/register').send({ name: 'Bob', ...creds, role: 'client' });
    const res = await request
      .post('/api/auth/login')
      .send({ email: creds.email, password: 'WrongPassword!' });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
    expect(res.body.message).toBe('Invalid credentials');
  });
});

describe('Rotating refresh tokens & reuse detection', () => {
  const creds = { email: 'rotator@example.com', password: 'Password123' };

  it('rotates refresh token on POST /api/auth/refresh and invalidates the old one', async () => {
    const reg = await request
      .post('/api/auth/register')
      .send({ name: 'Rotator', ...creds, role: 'freelancer' });
    const first = extractRefreshCookie(reg.headers['set-cookie']);

    const refreshRes = await request
      .post('/api/auth/refresh')
      .set('Cookie', first.cookiePair);

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeDefined();
    expect(JSON.stringify(refreshRes.body)).not.toContain('password');

    const second = extractRefreshCookie(refreshRes.headers['set-cookie']);
    expect(second.tokenValue).not.toBe(first.tokenValue);

    const oldHash = createHash('sha256').update(first.tokenValue).digest('hex');
    const newHash = createHash('sha256').update(second.tokenValue).digest('hex');
    const oldDoc = await RefreshToken.findOne({ tokenHash: oldHash });
    expect(oldDoc?.revokedAt).not.toBeNull();
    expect(oldDoc?.replacedByHash).toBe(newHash);
  });

  it('revokes the entire token family if a previously rotated token is replayed', async () => {
    const reg = await request
      .post('/api/auth/register')
      .send({ name: 'Victim', ...creds, role: 'client' });
    const token1 = extractRefreshCookie(reg.headers['set-cookie']);

    // Legitimate rotation: token1 -> token2
    const rot1 = await request
      .post('/api/auth/refresh')
      .set('Cookie', token1.cookiePair);
    expect(rot1.status).toBe(200);
    const token2 = extractRefreshCookie(rot1.headers['set-cookie']);

    // Attacker replays stolen token1!
    const replay = await request
      .post('/api/auth/refresh')
      .set('Cookie', token1.cookiePair);
    expect(replay.status).toBe(401);
    expect(replay.body.message).toBe('Refresh token reuse detected');

    // Now even the legitimate token2 in the same family MUST be revoked!
    const afterReuse = await request
      .post('/api/auth/refresh')
      .set('Cookie', token2.cookiePair);
    expect(afterReuse.status).toBe(401);
  });
});

describe('Logout and Logout-All', () => {
  const creds = { email: 'logout@example.com', password: 'Password123' };

  it('POST /api/auth/logout revokes current session and clears cookie', async () => {
    const reg = await request
      .post('/api/auth/register')
      .send({ name: 'Logouter', ...creds, role: 'client' });
    const cookie = extractRefreshCookie(reg.headers['set-cookie']);

    const logoutRes = await request
      .post('/api/auth/logout')
      .set('Cookie', cookie.cookiePair);
    expect(logoutRes.status).toBe(200);

    const refreshAfter = await request
      .post('/api/auth/refresh')
      .set('Cookie', cookie.cookiePair);
    expect(refreshAfter.status).toBe(401);
  });

  it('POST /api/auth/logout-all revokes all active families for the user', async () => {
    const reg = await request
      .post('/api/auth/register')
      .send({ name: 'MultiDevice', ...creds, role: 'freelancer' });
    const device1Cookie = extractRefreshCookie(reg.headers['set-cookie']);
    const { accessToken } = reg.body.data as { accessToken: string };

    // Second login creates a second token family
    const login2 = await request.post('/api/auth/login').send(creds);
    const device2Cookie = extractRefreshCookie(login2.headers['set-cookie']);

    const logoutAllRes = await request
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(logoutAllRes.status).toBe(200);

    const r1 = await request.post('/api/auth/refresh').set('Cookie', device1Cookie.cookiePair);
    const r2 = await request.post('/api/auth/refresh').set('Cookie', device2Cookie.cookiePair);
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
  });
});

describe('Rate limiting, Helmet, and strict CORS', () => {
  it('triggers 429 TOO_MANY_REQUESTS on login and register after limit is exceeded', async () => {
    const rateLimitedRequest = supertest(createApp()); // default rateLimitMax = 10

    for (let i = 0; i < 10; i++) {
      await rateLimitedRequest
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong' });
    }
    const blockedLogin = await rateLimitedRequest
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong' });
    expect(blockedLogin.status).toBe(429);
    expect(blockedLogin.body.code).toBe('TOO_MANY_REQUESTS');

    for (let i = 0; i < 10; i++) {
      await rateLimitedRequest
        .post('/api/auth/register')
        .send({ name: 'Bad', email: 'bad', password: 'short', role: 'client' });
    }
    const blockedRegister = await rateLimitedRequest
      .post('/api/auth/register')
      .send({ name: 'Bad', email: 'bad', password: 'short', role: 'client' });
    expect(blockedRegister.status).toBe(429);
    expect(blockedRegister.body.code).toBe('TOO_MANY_REQUESTS');
  });

  it('sets Helmet security headers and rejects disallowed CORS origins', async () => {
    const okRes = await request.get('/health').set('Origin', env.CLIENT_ORIGIN);
    expect(okRes.status).toBe(200);
    expect(okRes.headers['x-content-type-options']).toBe('nosniff');
    expect(okRes.headers['access-control-allow-origin']).toBe(env.CLIENT_ORIGIN);

    const badOrigin = await request.get('/health').set('Origin', 'https://evil.example.com');
    expect(badOrigin.status).toBe(403);
  });

  it('rejects NoSQL operator injection payloads and handles mixed-case email consistently', async () => {
    // Mixed-case email registration & login normalization + case-insensitive duplicate conflict
    const first = await request.post('/api/auth/register').send({
      name: 'Case User',
      email: 'MixedCase@Example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    expect(first.status).toBe(201);

    const dupMixed = await request.post('/api/auth/register').send({
      name: 'Dup Case User',
      email: 'mixedcase@example.com',
      password: 'Password123',
      role: 'freelancer',
    });
    expect(dupMixed.status).toBe(409);

    const mixedLogin = await request.post('/api/auth/login').send({
      email: 'MIXEDCASE@example.com',
      password: 'Password123',
    });
    expect(mixedLogin.status).toBe(200);

    // NoSQL operator injection rejected cleanly with 400
    const nosqlBody = await request.post('/api/auth/login').send({
      email: { $ne: null },
      password: 'Password123',
    });
    expect(nosqlBody.status).toBe(400);

    const nosqlQuery = await request
      .get('/api/projects?status[$ne]=closed')
      .set('Authorization', `Bearer ${first.body.data.accessToken as string}`);
    expect(nosqlQuery.status).toBe(400);

    const ready = await request.get('/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.status).toBe('ready');
  });
});
