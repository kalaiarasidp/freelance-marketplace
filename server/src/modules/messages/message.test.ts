/**
 * Socket.IO, Messages, Read Receipts, Presence, Typing, Rate Limiting &
 * Job-Queue In-App Notification Delivery Integration Tests.
 */
import { createServer, Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { io as ioc, Socket as ClientSocket } from 'socket.io-client';
import { Server as SocketServer } from 'socket.io';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { createSocketServer } from '../../realtime/socketServer';
import { RefreshToken } from '../auth/refreshToken.model';
import { Contract } from '../contracts/contract.model';
import { createDefaultJobHandlers, JOB_TYPES } from '../jobs/job.handlers';
import { BackgroundJob } from '../jobs/job.model';
import { JobWorker } from '../jobs/job.worker';
import { Notification, ProcessedEffect } from '../jobs/jobEffects.model';
import { setNotificationPushHandler } from '../notifications/notification.module';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { Message } from './message.model';

let replset: MongoMemoryReplSet;
let httpServer: HttpServer;
let ioServer: SocketServer;
let baseUrl: string;
let request: ReturnType<typeof supertest>;
const openSockets: ClientSocket[] = [];

function connectClient(token?: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = ioc(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      auth: token ? { token } : undefined,
    });
    openSockets.push(client);
    client.once('connect', () => resolve(client));
    client.once('connect_error', (err) => reject(err));
  });
}

function emitWithAck<T = Record<string, unknown>>(
  socket: ClientSocket,
  event: string,
  payload: unknown,
): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res: T) => resolve(res));
  });
}

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([
    User.init(),
    RefreshToken.init(),
    Project.init(),
    Contract.init(),
    Message.init(),
    BackgroundJob.init(),
    Notification.init(),
    ProcessedEffect.init(),
  ]);

  const app = createApp({ authRateLimitMax: 100 });
  request = supertest(app);
  httpServer = createServer(app);
  ioServer = createSocketServer(httpServer, {
    messageRateLimitMax: 5,
    messageRateLimitWindowMs: 10_000,
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address();
  if (typeof addr === 'object' && addr) {
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }
}, 60_000);

afterEach(async () => {
  while (openSockets.length > 0) {
    const sock = openSockets.pop()!;
    sock.disconnect();
  }
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key]!.deleteMany({});
  }
});

afterAll(async () => {
  setNotificationPushHandler(null);
  await ioServer.close();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await mongoose.disconnect();
  await replset.stop();
});

async function setupContractParties() {
  const clReg = await request.post('/api/auth/register').send({
    name: 'Client Party',
    email: `msg-cl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'client',
  });
  const flReg = await request.post('/api/auth/register').send({
    name: 'Freelancer Party',
    email: `msg-fl-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'freelancer',
  });
  const outsiderReg = await request.post('/api/auth/register').send({
    name: 'Outsider',
    email: `msg-out-${Math.random()}@example.com`,
    password: 'Password123',
    role: 'freelancer',
  });

  const client = clReg.body.data as { accessToken: string; user: { _id: string } };
  const freelancer = flReg.body.data as { accessToken: string; user: { _id: string } };
  const outsider = outsiderReg.body.data as { accessToken: string; user: { _id: string } };
  const adminToken = jwt.sign(
    { sub: new mongoose.Types.ObjectId().toString(), role: 'admin' },
    env.JWT_SECRET,
    { expiresIn: '15m' },
  );

  const project = await Project.create({
    clientId: client.user._id,
    title: 'Realtime Chat Project',
    description: 'Contract messaging & notifications integration test.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: 200000,
    budgetMaxPaise: 400000,
    deadline: new Date(Date.now() + 14 * 86400_000),
    status: 'in_progress',
  });

  const contract = await Contract.create({
    projectId: project._id,
    clientId: client.user._id,
    freelancerId: freelancer.user._id,
    agreedPaise: 300000,
    status: 'active',
  });

  return { client, freelancer, outsider, adminToken, project, contract };
}

describe('Socket.IO handshake, contract rooms, persistence & catch-up', () => {
  it('rejects unauthenticated or invalid JWT handshakes', async () => {
    await expect(connectClient(undefined)).rejects.toThrow(/UNAUTHORIZED/i);
    await expect(connectClient('invalid.jwt.token')).rejects.toThrow(/UNAUTHORIZED/i);
  });

  it('rejects unauthorized contract room joins & history reads, persists messages, and catches up on reconnect', async () => {
    const { client, freelancer, outsider, adminToken, contract } = await setupContractParties();
    const contractId = contract._id.toString();

    const clSock = await connectClient(client.accessToken);
    const flSock = await connectClient(freelancer.accessToken);
    const outSock = await connectClient(outsider.accessToken);
    const adminSock = await connectClient(adminToken);

    // Outsider & admin are rejected from joining the two-party contract room
    const outJoin = await emitWithAck<{ ok: boolean; code?: string }>(
      outSock,
      'contract:join',
      { contractId },
    );
    expect(outJoin.ok).toBe(false);
    expect(outJoin.code).toBe('FORBIDDEN');

    const adminJoin = await emitWithAck<{ ok: boolean; code?: string }>(
      adminSock,
      'contract:join',
      { contractId },
    );
    expect(adminJoin.ok).toBe(false);
    expect(adminJoin.code).toBe('FORBIDDEN');

    // Outsider cannot read HTTP message history either
    expect(
      (
        await request
          .get(`/api/contracts/${contractId}/messages`)
          .set('Authorization', `Bearer ${outsider.accessToken}`)
      ).status,
    ).toBe(403);

    // Both parties join cleanly
    const clJoin = await emitWithAck<{ ok: boolean; presence: Record<string, boolean> }>(
      clSock,
      'contract:join',
      { contractId },
    );
    const flJoin = await emitWithAck<{ ok: boolean }>(flSock, 'contract:join', {
      contractId,
    });
    expect(clJoin.ok).toBe(true);
    expect(flJoin.ok).toBe(true);

    // Real-time delivery + persistence
    const receivedPromise = new Promise<{ _id: string; body: string }>((resolve) => {
      flSock.once('message:new', (msg: { _id: string; body: string }) => resolve(msg));
    });

    const send1 = await emitWithAck<{ ok: boolean; message: { _id: string } }>(
      clSock,
      'message:send',
      { contractId, body: 'Hello, ready to start?' },
    );
    expect(send1.ok).toBe(true);
    const liveMsg = await receivedPromise;
    expect(liveMsg.body).toBe('Hello, ready to start?');

    // Freelancer disconnects; client sends 2 messages while freelancer is offline
    flSock.disconnect();
    await emitWithAck(clSock, 'message:send', { contractId, body: 'Missed message #1' });
    await emitWithAck(clSock, 'message:send', { contractId, body: 'Missed message #2' });

    // Freelancer reconnects and fetches missed messages after liveMsg._id
    const flReconnected = await connectClient(freelancer.accessToken);
    expect(flReconnected.connected).toBe(true);

    const missedRes = await request
      .get(`/api/contracts/${contractId}/messages?afterId=${liveMsg._id}&page=1&limit=10`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`);

    expect(missedRes.status).toBe(200);
    expect(missedRes.body.data).toHaveLength(2);
    expect(missedRes.body.data.map((m: { body: string }) => m.body)).toEqual([
      'Missed message #1',
      'Missed message #2',
    ]);

    // Paginated full history check
    const matches = await request.get(`/api/contracts/${contractId}/messages`)
      .query({ q: 'MISSED', page: 2, limit: 1 })
      .set('Authorization', `Bearer ${freelancer.accessToken}`).expect(200);
    expect(matches.body.pagination.total).toBe(2);
    expect(matches.body.data[0].body).toBe('Missed message #2');
    const literal = await request.get(`/api/contracts/${contractId}/messages`)
      .query({ q: '?' }).set('Authorization', `Bearer ${client.accessToken}`).expect(200);
    expect(literal.body.pagination.total).toBe(1);

    const page1 = await request
      .get(`/api/contracts/${contractId}/messages?page=1&limit=2`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.pagination).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNext: true,
      hasPrev: false,
    });
  });
});

describe('Read receipts, typing, presence, message rate limiting & job notifications', () => {
  it('records and broadcasts read receipts and typing indicators, and enforces message rate limits', async () => {
    const { client, freelancer, contract } = await setupContractParties();
    const contractId = contract._id.toString();

    const clSock = await connectClient(client.accessToken);
    const flSock = await connectClient(freelancer.accessToken);

    await emitWithAck(clSock, 'contract:join', { contractId });
    await emitWithAck(flSock, 'contract:join', { contractId });

    // Typing indicator
    const typingPromise = new Promise<{ userId: string; isTyping: boolean }>((resolve) => {
      flSock.once('typing:update', (ev: { userId: string; isTyping: boolean }) => resolve(ev));
    });
    clSock.emit('typing:start', { contractId });
    const typingEv = await typingPromise;
    expect(typingEv.userId).toBe(client.user._id);
    expect(typingEv.isTyping).toBe(true);

    // Send message then freelancer marks read -> broadcast + persisted
    const sent = await emitWithAck<{ ok: boolean; message: { _id: string } }>(
      clSock,
      'message:send',
      { contractId, body: 'Please review milestone 1' },
    );
    const messageId = sent.message._id;

    const receiptPromise = new Promise<{ messageId: string; userId: string }>((resolve) => {
      clSock.once('message:read_receipt', (r: { messageId: string; userId: string }) =>
        resolve(r),
      );
    });

    const readAck = await emitWithAck<{ ok: boolean }>(flSock, 'message:read', {
      contractId,
      messageId,
    });
    expect(readAck.ok).toBe(true);

    const receipt = await receiptPromise;
    expect(receipt.messageId).toBe(messageId);
    expect(receipt.userId).toBe(freelancer.user._id);

    const savedMsg = await Message.findById(messageId);
    expect(savedMsg?.readBy.map((r) => r.userId.toString())).toContain(freelancer.user._id);

    // Rate limit (test server configured with messageRateLimitMax = 5; clSock sent 1 above)
    for (let i = 0; i < 4; i++) {
      const ok = await emitWithAck<{ ok: boolean }>(clSock, 'message:send', {
        contractId,
        body: `Msg ${i + 2}`,
      });
      expect(ok.ok).toBe(true);
    }

    const rateLimited = await emitWithAck<{ ok: boolean; code?: string }>(
      clSock,
      'message:send',
      { contractId, body: '6th message blocked' },
    );
    expect(rateLimited.ok).toBe(false);
    expect(rateLimited.code).toBe('TOO_MANY_REQUESTS');
  });

  it('delivers persisted in-app notifications created by the job queue via Socket.IO and REST API', async () => {
    const { client, freelancer, outsider, project } = await setupContractParties();

    const flSock = await connectClient(freelancer.accessToken);

    const liveNotifPromise = new Promise<{ title: string; type: string }>((resolve) => {
      flSock.once('notification:new', (n: { title: string; type: string }) => resolve(n));
    });

    const proposalId = new mongoose.Types.ObjectId().toString();
    await BackgroundJob.create({
      type: JOB_TYPES.NOTIFY_PROPOSAL_ACCEPTED,
      payload: {
        proposalId,
        projectId: project._id.toString(),
        clientId: client.user._id,
        freelancerId: freelancer.user._id,
        agreedPaise: 300000,
      },
      status: 'pending',
    });

    const worker = new JobWorker(createDefaultJobHandlers());
    expect(await worker.processOnce()).toBe(true);

    // Live Socket.IO delivery
    const liveNotif = await liveNotifPromise;
    expect(liveNotif.type).toBe('PROPOSAL_ACCEPTED');
    expect(liveNotif.title).toBe('Proposal Accepted');

    // Persisted REST retrieval & mark read
    const listRes = await request
      .get('/api/notifications')
      .set('Authorization', `Bearer ${freelancer.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    const notifId = (listRes.body.data[0] as { _id: string; read: boolean })._id;
    expect(listRes.body.data[0].read).toBe(false);

    // Outsider cannot mark another user's notification read (403)
    expect(
      (
        await request
          .patch(`/api/notifications/${notifId}/read`)
          .set('Authorization', `Bearer ${outsider.accessToken}`)
      ).status,
    ).toBe(403);

    // Recipient marks read (200)
    const readRes = await request
      .patch(`/api/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${freelancer.accessToken}`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.notification.read).toBe(true);
  });
});
