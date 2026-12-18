/**
 * Repeatable benchmark for GET /api/projects against the deterministic 10,000-project seed.
 *
 * Phases:
 *   1. Without secondary indexes (COLLSCAN + in-memory SORT), lru-cache OFF
 *   2. With ESR compound indexes (IXSCAN), lru-cache OFF
 *   3. With ESR compound indexes (IXSCAN) + lru-cache ON
 *   4. Indexed full-text search (?q=booking&sort=relevance) with cache OFF vs ON
 *
 * Also captures and prints MongoDB `explain('executionStats')` plans before and after indexing.
 *
 * Run:
 *   npm run benchmark:search --workspace=server
 * Optional external MongoDB URI:
 *   BENCHMARK_MONGODB_URI=mongodb://127.0.0.1:27017/skillbridge?replicaSet=rs0 npm run benchmark:search --workspace=server
 */
import http from 'node:http';
import os from 'node:os';
import autocannon from 'autocannon';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

// Provide local defaults if .env is absent in isolated benchmark runs.
dotenv.config();
process.env['NODE_ENV'] = process.env['NODE_ENV'] ?? 'development';
process.env['MONGODB_URI'] =
  process.env['BENCHMARK_MONGODB_URI'] ??
  process.env['MONGODB_URI'] ??
  'mongodb://127.0.0.1:27017/skillbridge-bench';
process.env['JWT_SECRET'] = process.env['JWT_SECRET'] ?? 'benchmark-secret-at-least-16-chars';
process.env['WEBHOOK_SECRET'] =
  process.env['WEBHOOK_SECRET'] ?? 'benchmark-webhook-secret-at-least-16';
process.env['CLIENT_ORIGIN'] = process.env['CLIENT_ORIGIN'] ?? 'http://localhost:5173';
process.env['RUN_WORKER_IN_PROCESS'] = 'false';

import { createApp } from '../app';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { Project } from '../modules/projects/project.model';
import { projectListCache } from '../modules/projects/projectListCache';
import { seedDatabase } from '../seed';

interface ExplainSummary {
  label: string;
  winningStage: string;
  indexName: string | null;
  hasInMemorySort: boolean;
  nReturned: number;
  totalDocsExamined: number;
  totalKeysExamined: number;
  executionTimeMillis: number;
}

interface AutocannonSummary {
  phase: string;
  requestsPerSec: number;
  totalRequests: number;
  non2xx: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  meanMs: number;
  cacheHitRate?: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 100) / 100;
}

function collectStages(node: Record<string, unknown> | undefined, out: string[]): void {
  if (!node) return;
  if (typeof node['stage'] === 'string') {
    out.push(node['stage']);
  }
  if (node['inputStage'] && typeof node['inputStage'] === 'object') {
    collectStages(node['inputStage'] as Record<string, unknown>, out);
  }
  if (Array.isArray(node['inputStages'])) {
    for (const child of node['inputStages']) {
      if (child && typeof child === 'object') {
        collectStages(child as Record<string, unknown>, out);
      }
    }
  }
}

function findIndexName(node: Record<string, unknown> | undefined): string | null {
  if (!node) return null;
  if (typeof node['indexName'] === 'string') {
    return node['indexName'];
  }
  if (node['inputStage'] && typeof node['inputStage'] === 'object') {
    const found = findIndexName(node['inputStage'] as Record<string, unknown>);
    if (found) return found;
  }
  if (Array.isArray(node['inputStages'])) {
    for (const child of node['inputStages']) {
      if (child && typeof child === 'object') {
        const found = findIndexName(child as Record<string, unknown>);
        if (found) return found;
      }
    }
  }
  return null;
}

async function runExplain(
  label: string,
  filter: Record<string, unknown>,
  sort: Record<string, 1 | -1 | { $meta: 'textScore' }>,
): Promise<ExplainSummary> {
  const raw = (await Project.collection
    .find(filter)
    .sort(sort as Record<string, 1 | -1>)
    .limit(21)
    .explain('executionStats')) as Record<string, unknown>;

  const queryPlanner = raw['queryPlanner'] as Record<string, unknown> | undefined;
  const winningPlan = queryPlanner?.['winningPlan'] as Record<string, unknown> | undefined;
  const stats = raw['executionStats'] as Record<string, unknown> | undefined;

  const stages: string[] = [];
  collectStages(winningPlan, stages);

  return {
    label,
    winningStage: stages.join(' -> ') || 'UNKNOWN',
    indexName: findIndexName(winningPlan),
    hasInMemorySort: stages.includes('SORT'),
    nReturned: Number(stats?.['nReturned'] ?? 0),
    totalDocsExamined: Number(stats?.['totalDocsExamined'] ?? 0),
    totalKeysExamined: Number(stats?.['totalKeysExamined'] ?? 0),
    executionTimeMillis: Number(stats?.['executionTimeMillis'] ?? 0),
  };
}

async function runAutocannonLoad(params: {
  phase: string;
  baseUrl: string;
  token: string;
  paths: string[];
  connections: number;
  durationSec: number;
}): Promise<AutocannonSummary> {
  const latencies: number[] = [];

  const result = await new Promise<autocannon.Result>((resolve, reject) => {
    const instance = autocannon(
      {
        url: params.baseUrl,
        connections: params.connections,
        duration: params.durationSec,
        headers: {
          Authorization: `Bearer ${params.token}`,
        },
        requests: params.paths.map((path) => ({
          method: 'GET',
          path,
        })),
      },
      (err, res) => {
        if (err) return reject(err);
        resolve(res);
      },
    );

    instance.on('response', (_client, _statusCode, _resBytes, responseTime) => {
      latencies.push(responseTime);
    });
  });

  latencies.sort((a, b) => a - b);

  return {
    phase: params.phase,
    requestsPerSec: Math.round(result.requests.average * 10) / 10,
    totalRequests: result.requests.total,
    non2xx: result.non2xx,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    meanMs: Math.round(result.latency.mean * 100) / 100,
  };
}

async function main(): Promise<void> {
  logger.level = 'silent';

  let replset: MongoMemoryReplSet | null = null;
  const externalUri = process.env['BENCHMARK_MONGODB_URI'];
  if (externalUri) {
    await mongoose.connect(externalUri);
  } else {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replset.getUri());
  }

  let server: http.Server | null = null;

  try {
    const seedStart = Date.now();
    const seedSummary = await seedDatabase();
    const seedMs = Date.now() - seedStart;

    const buildInfo = await mongoose.connection.db!.admin().command({ buildInfo: 1 });
    const mongoVersion = String(buildInfo['version'] ?? 'unknown');

    const app = createApp({ authRateLimitMax: 100_000 });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind benchmark HTTP server');
    }
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const token = jwt.sign(
      { sub: new mongoose.Types.ObjectId().toString(), role: 'freelancer' },
      env.JWT_SECRET,
      { expiresIn: '1h' },
    );

    const filterSortPaths = [
      '/api/projects?status=open&sort=newest&limit=20',
      '/api/projects?category=backend-api&sort=newest&limit=20',
      '/api/projects?skills=typescript,nodejs&sort=newest&limit=20',
      '/api/projects?status=open&minBudgetPaise=500000&sort=budget&limit=20',
    ];
    const textSearchPath = ['/api/projects?q=booking&sort=relevance&limit=20'];

    const connections = 16;
    const durationSec = 8;

    // -----------------------------------------------------------------------
    // PHASE 1: Drop secondary indexes (only _id_ remains) + lru-cache OFF
    // -----------------------------------------------------------------------
    projectListCache.setEnabled(false);
    await Project.collection.dropIndexes();

    const explainBefore: ExplainSummary[] = [
      await runExplain(
        'Newest (no index)',
        { deletedAt: null, status: 'open' },
        { createdAt: -1, _id: -1 },
      ),
      await runExplain(
        'Category filter (no index)',
        { deletedAt: null, status: 'open', category: 'backend-api' },
        { createdAt: -1, _id: -1 },
      ),
      await runExplain(
        'Skills filter (no index)',
        { deletedAt: null, status: 'open', requiredSkills: { $in: ['typescript', 'nodejs'] } },
        { createdAt: -1, _id: -1 },
      ),
      await runExplain(
        'Budget sort (no index)',
        { deletedAt: null, status: 'open', budgetMaxPaise: { $gte: 500000 } },
        { budgetMaxPaise: -1, _id: -1 },
      ),
    ];

    // Warm Express route compilation before measuring Phase 1
    await runAutocannonLoad({
      phase: 'warmup',
      baseUrl,
      token,
      paths: filterSortPaths,
      connections: 4,
      durationSec: 2,
    });

    const phase1 = await runAutocannonLoad({
      phase: '1. No Secondary Indexes (COLLSCAN + SORT), Cache OFF',
      baseUrl,
      token,
      paths: filterSortPaths,
      connections,
      durationSec,
    });

    // -----------------------------------------------------------------------
    // PHASE 2: Recreate ESR compound indexes + text index, lru-cache OFF
    // -----------------------------------------------------------------------
    await Project.createIndexes();

    const explainAfter: ExplainSummary[] = [
      await runExplain(
        'Newest (indexed)',
        { deletedAt: null, status: 'open' },
        { createdAt: -1, _id: -1 },
      ),
      await runExplain(
        'Category filter (indexed)',
        { deletedAt: null, status: 'open', category: 'backend-api' },
        { createdAt: -1, _id: -1 },
      ),
      await runExplain(
        'Skills filter (indexed)',
        { deletedAt: null, status: 'open', requiredSkills: { $in: ['typescript', 'nodejs'] } },
        { createdAt: -1, _id: -1 },
      ),
      await runExplain(
        'Budget sort (indexed)',
        { deletedAt: null, status: 'open', budgetMaxPaise: { $gte: 500000 } },
        { budgetMaxPaise: -1, _id: -1 },
      ),
      await runExplain(
        'Text search (project_text_idx)',
        { deletedAt: null, status: 'open', $text: { $search: 'booking' } },
        { score: { $meta: 'textScore' } },
      ),
    ];

    const phase2 = await runAutocannonLoad({
      phase: '2. With ESR Indexes (IXSCAN), Cache OFF',
      baseUrl,
      token,
      paths: filterSortPaths,
      connections,
      durationSec,
    });

    const phase2Text = await runAutocannonLoad({
      phase: '2b. Text Search (?q=booking), Cache OFF',
      baseUrl,
      token,
      paths: textSearchPath,
      connections,
      durationSec,
    });

    // -----------------------------------------------------------------------
    // PHASE 3: With ESR indexes + lru-cache ON (hot queries)
    // -----------------------------------------------------------------------
    projectListCache.setEnabled(true);
    projectListCache.invalidate();
    projectListCache.resetStats();

    // Prime the 4 hot queries once (cold -> warm), then clear stats to observe load-test hit ratio
    for (const p of [...filterSortPaths, ...textSearchPath]) {
      await fetch(`${baseUrl}${p}`, { headers: { Authorization: `Bearer ${token}` } });
    }
    projectListCache.resetStats();

    const phase3 = await runAutocannonLoad({
      phase: '3. With ESR Indexes + lru-cache ON (hot workload)',
      baseUrl,
      token,
      paths: filterSortPaths,
      connections,
      durationSec,
    });
    const stats3 = projectListCache.getStats();
    const totalLookups3 = stats3.hits + stats3.misses;
    phase3.cacheHitRate =
      totalLookups3 > 0 ? `${((stats3.hits / totalLookups3) * 100).toFixed(2)}%` : 'N/A';

    projectListCache.resetStats();
    const phase3Text = await runAutocannonLoad({
      phase: '3b. Text Search (?q=booking) + lru-cache ON',
      baseUrl,
      token,
      paths: textSearchPath,
      connections,
      durationSec,
    });
    const stats3Text = projectListCache.getStats();
    const totalLookups3Text = stats3Text.hits + stats3Text.misses;
    phase3Text.cacheHitRate =
      totalLookups3Text > 0
        ? `${((stats3Text.hits / totalLookups3Text) * 100).toFixed(2)}%`
        : 'N/A';

    const report = {
      environment: {
        platform: `${os.platform()} ${os.arch()} (${os.release()})`,
        cpu: os.cpus()[0]?.model ?? 'unknown',
        logicalCores: os.cpus().length,
        totalRamGB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
        nodeVersion: process.version,
        mongoVersion,
        mongoMode: externalUri ? 'external' : 'MongoMemoryReplSet (single-node RS)',
      },
      dataset: {
        ...seedSummary,
        seedMs,
        prngSeed: 20261126,
      },
      loadConfig: {
        tool: 'autocannon',
        connections,
        durationSec,
        filterSortPaths,
        textSearchPath,
      },
      results: [phase1, phase2, phase3, phase2Text, phase3Text],
      explainBefore,
      explainAfter,
    };

    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await mongoose.disconnect();
    if (replset) {
      await replset.stop();
    }
  }
}

main().catch((err) => {
  console.error('❌ Benchmark failed:', err);
  process.exit(1);
});
