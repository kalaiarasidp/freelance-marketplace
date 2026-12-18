/**
 * Upload & StorageProvider tests:
 * - Valid PNG, PDF, TXT uploads with random stored keys and authorized download
 * - Spoofed MIME/extension rejected by magic-byte content inspector
 * - Disallowed extension rejected (400)
 * - Oversized file rejected (413)
 * - Unauthorized non-party user download rejected (403)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { JwtPayload } from '../../types';
import { AuditLog } from '../audit/auditLog.model';
import { Contract } from '../contracts/contract.model';
import { Project } from '../projects/project.model';
import { User } from '../users/user.model';
import { Upload } from './upload.model';

let replset: MongoMemoryReplSet;
let request: ReturnType<typeof supertest>;

const PNG_MAGIC_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf-8');
const EXE_SPOOF_BUFFER = Buffer.from('MZ\x90\x00\x03\x00\x00\x00This is a PE executable', 'latin1');

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  await Promise.all([User.init(), Project.init(), Contract.init(), Upload.init(), AuditLog.init()]);
  request = supertest(createApp({ authRateLimitMax: 100 }));
}, 60_000);

afterAll(async () => {
  await fs.rm(path.resolve(env.UPLOAD_DIR), { recursive: true, force: true });
  await mongoose.disconnect();
  await replset.stop();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key]!.deleteMany({});
  }
  await fs.rm(path.resolve(env.UPLOAD_DIR), { recursive: true, force: true });
});

function signToken(sub: string, role: JwtPayload['role']): string {
  return jwt.sign({ sub, role }, env.JWT_SECRET, { expiresIn: '15m' });
}

async function seedContract() {
  const clientId = new mongoose.Types.ObjectId();
  const freelancerId = new mongoose.Types.ObjectId();
  const project = await Project.create({
    clientId,
    title: 'Uploads Contract Project',
    description: 'Testing file uploads and magic byte verification.',
    requiredSkills: ['typescript'],
    category: 'backend-api',
    budgetMinPaise: 100000,
    budgetMaxPaise: 300000,
    deadline: new Date(Date.now() + 7 * 86400_000),
    status: 'in_progress',
  });
  const contract = await Contract.create({
    projectId: project._id,
    clientId,
    freelancerId,
    agreedPaise: 150000,
    status: 'active',
    history: [
      {
        fromStatus: null,
        toStatus: 'active',
        changedBy: clientId,
        changedByRole: 'client',
        reason: 'Initial',
        changedAt: new Date(),
      },
    ],
  });
  return { clientId, freelancerId, contract };
}

describe('Uploads & StorageProvider security', () => {
  it('stores valid PNG with a random filename on disk and allows authorized download', async () => {
    const { clientId, freelancerId, contract } = await seedContract();
    const freelancerToken = signToken(freelancerId.toString(), 'freelancer');
    const clientToken = signToken(clientId.toString(), 'client');
    const outsiderToken = signToken(new mongoose.Types.ObjectId().toString(), 'client');

    const uploadRes = await request
      .post(`/api/contracts/${contract._id.toString()}/uploads`)
      .set('Authorization', `Bearer ${freelancerToken}`)
      .field('purpose', 'deliverable')
      .attach('file', PNG_MAGIC_BUFFER, { filename: 'screenshot.png', contentType: 'image/png' });

    expect(uploadRes.status).toBe(201);
    const upload = uploadRes.body.data.upload as {
      _id: string;
      storedKey: string;
      originalName: string;
      mimeType: string;
    };
    expect(upload.originalName).toBe('screenshot.png');
    expect(upload.storedKey).not.toBe('screenshot.png');
    expect(upload.storedKey.endsWith('.png')).toBe(true);

    const diskStat = await fs.stat(path.resolve(env.UPLOAD_DIR, upload.storedKey));
    expect(diskStat.isFile()).toBe(true);

    // Outsider denied (403)
    const denied = await request
      .get(`/api/uploads/${upload._id}/download`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(denied.status).toBe(403);

    // Client party downloads exact bytes
    const download = await request
      .get(`/api/uploads/${upload._id}/download`)
      .set('Authorization', `Bearer ${clientToken}`);
    expect(download.status).toBe(200);
    expect(Buffer.compare(download.body as Buffer, PNG_MAGIC_BUFFER)).toBe(0);
  });

  it('rejects magic-byte spoofed PNG (PE executable renamed to .png)', async () => {
    const { freelancerId, contract } = await seedContract();
    const token = signToken(freelancerId.toString(), 'freelancer');

    const res = await request
      .post(`/api/contracts/${contract._id.toString()}/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', EXE_SPOOF_BUFFER, { filename: 'evil.png', contentType: 'image/png' });

    expect(res.status).toBe(400);
    expect(await Upload.countDocuments({})).toBe(0);
  });

  it('accepts valid PDF and rejects disallowed extension or oversized files (413)', async () => {
    const { clientId, contract } = await seedContract();
    const token = signToken(clientId.toString(), 'client');

    const pdfRes = await request
      .post(`/api/contracts/${contract._id.toString()}/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .field('purpose', 'dispute_evidence')
      .attach('file', PDF_BUFFER, { filename: 'spec.pdf', contentType: 'application/pdf' });
    expect(pdfRes.status).toBe(201);

    const badExt = await request
      .post(`/api/contracts/${contract._id.toString()}/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('<svg></svg>'), {
        filename: 'xss.svg',
        contentType: 'image/svg+xml',
      });
    expect(badExt.status).toBe(400);

    const oversized = Buffer.alloc(env.MAX_UPLOAD_BYTES + 1024, 0x41);
    const bigRes = await request
      .post(`/api/contracts/${contract._id.toString()}/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', oversized, { filename: 'huge.txt', contentType: 'text/plain' });
    expect(bigRes.status).toBe(413);
  });
});
