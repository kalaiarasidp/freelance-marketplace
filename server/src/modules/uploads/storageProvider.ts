/**
 * StorageProvider abstraction and local-disk implementation.
 *
 * NOTE: Many hosting platforms (Render, Heroku, Cloud Run, Fly ephemeral volumes)
 * wipe local container disks on redeploy or restart. Swap LocalDiskStorageProvider
 * for an object-storage provider (S3, GCS, R2) when deploying to production.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env';
import { HttpError } from '../../utils/HttpError';

export interface StorageProvider {
  save(key: string, buffer: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export class LocalDiskStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir: string = env.UPLOAD_DIR) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    const cleanKey = path.basename(key);
    if (!cleanKey || cleanKey !== key || key.includes('..')) {
      throw new HttpError(400, 'Invalid storage key');
    }
    const target = path.resolve(this.baseDir, cleanKey);
    if (!target.startsWith(this.baseDir + path.sep)) {
      throw new HttpError(400, 'Resolved path escapes upload root');
    }
    return target;
  }

  async save(key: string, buffer: Buffer): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const target = this.resolveSafePath(key);
    await fs.writeFile(target, buffer);
  }

  async read(key: string): Promise<Buffer> {
    const target = this.resolveSafePath(key);
    try {
      return await fs.readFile(target);
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code === 'ENOENT') {
        throw new HttpError(404, 'Stored file not found');
      }
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    try {
      await fs.unlink(target);
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export const storageProvider: StorageProvider = new LocalDiskStorageProvider();
