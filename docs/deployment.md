# SkillBridge Deployment & Scaling Guide

This guide covers:
1. Deploying a **free-tier demo** (MongoDB Atlas free cluster + static frontend host + long-running container backend).
2. Running the **production Docker Compose** stack (`docker-compose.prod.yml`).
3. Environment variables, index sync, demo accounts, and post-deploy smoke checks.
4. Which parts of SkillBridge are **single-instance only** today and what must change before scaling horizontally.

> **Important disclaimer — verify current provider limits yourself:**
> Hosting providers frequently revise free-plan quotas (RAM/CPU caps, monthly container hours, idle-sleep timers, MongoDB connection limits, WebSocket timeouts, and bandwidth caps). Before deploying, verify every chosen provider's current free-tier terms and limits directly on their pricing/docs pages.

---

## 1. Free-Tier Demo Architecture

| Component | Recommended Tier | Notes |
| --- | --- | --- |
| **Database** | **MongoDB Atlas M0 Free Cluster** | Atlas provisions M0 as a **replica set**, which is **required** for SkillBridge's multi-document MongoDB transactions (`proposal.service.ts` accept-proposal race guard, milestone creation, and `payment.service.ts` ledger + payment event writes). Standalone single-node MongoDB without `--replSet` will fail transactions. |
| **Client SPA** | **Static Host** (Cloudflare Pages, Vercel, Netlify, GitHub Pages) | Builds `client/dist` (`npm run build --workspace=client`) and configures an SPA fallback (`/* -> /index.html`). Set `VITE_API_ORIGIN` at build time to your API container URL (e.g. `https://skillbridge-api.onrender.com`). |
| **API + WebSocket Server** | **Container Host** (Render Web Service, Fly.io, Railway container) | Built from `server/Dockerfile`. Serves REST API (`/api`), health probes (`/health`, `/health/ready`), and Socket.IO (`/socket.io`). |

### Critical Hosting Constraints

1. **Socket.IO requires a long-running server — NOT serverless functions:**
   Platforms like Vercel Serverless Functions, AWS Lambda, or Cloudflare Workers tear down execution contexts between requests and cannot hold stateful WebSocket / Engine.IO connections (`server/src/realtime/socketServer.ts`) or run the background polling loop (`JobWorker`). Deploy the backend to a persistent container/VM host that supports HTTP `Upgrade: websocket`.
2. **Free container hosts may sleep on inactivity:**
   Free web services typically spin down after 10–15 minutes with no HTTP traffic. While sleeping:
   - Active Socket.IO client connections drop (clients auto-reconnect once a request wakes the container).
   - The in-process MongoDB job worker (`JobWorker` + `node-cron` daily analytics rollup when `RUN_WORKER_IN_PROCESS=true`) **pauses completely** until the container wakes up and resumes polling `BackgroundJob` documents.
3. **Ephemeral disks wipe local uploads:**
   `LocalDiskStorageProvider` stores evidence/deliverable files under `UPLOAD_DIR` (`./uploads`), which container hosts wipe on every redeploy or sleep/restart cycle. Swap the `StorageProvider` interface (`server/src/modules/uploads/storage.provider.ts`) for an S3/R2/GCS implementation before relying on persistent file uploads in production.

---

## 2. Environment Variables

### Server Runtime Variables (`server`)

| Variable | Required | Example (Free-Tier Cross-Origin Demo) | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `production` | Enables secure production defaults and JSON Pino logging. |
| `PORT` | Yes | `4000` (or provider-injected `PORT`) | HTTP + Socket.IO listen port. |
| `MONGODB_URI` | Yes | `mongodb+srv://user:pass@cluster.mongodb.net/skillbridge?retryWrites=true&w=majority` | MongoDB replica set / Atlas SRV connection string. |
| `JWT_SECRET` | Yes | 32+ random bytes (e.g. `openssl rand -hex 32`) | HS256 signing secret for access tokens (min 16 chars enforced at boot). |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | Short-lived access JWT TTL. |
| `JWT_REFRESH_EXPIRES_DAYS` | No | `7` | Refresh cookie & DB token family lifetime. |
| `WEBHOOK_SECRET` | Yes | 32+ random bytes | HMAC-SHA256 verification secret for `/api/payments/webhook`. |
| `CLIENT_ORIGIN` | Yes | `https://your-site.pages.dev` | Strict comma-separated CORS allowlist (also applied to Socket.IO). |
| `TRUST_PROXY` | No | `1` | Reverse-proxy hop count for `app.set('trust proxy', ...)` (`express-rate-limit` client IP resolution + `X-Forwarded-Proto`). |
| `COOKIE_SECURE` | No | `auto` (`true` outside `development`) | Controls `httpOnly` refresh cookie `Secure` flag (`'auto' \| 'true' \| 'false'`). When `NODE_ENV=production` and secure is enabled, cookies use `SameSite=None; Secure` so a static frontend on another domain can silently refresh via `credentials: 'include'`. |
| `RUN_WORKER_IN_PROCESS` | No | `true` (free tier) / `false` (split worker) | Runs `JobWorker` + `node-cron` inside `server/src/index.ts`. Set `'false'` when running `server/dist/worker.js` separately. |
| `WORKER_POLL_INTERVAL_MS` | No | `2000` | Poll interval in milliseconds for `BackgroundJob` queue claiming. |
| `UPLOAD_DIR` | No | `/app/uploads` (or `/tmp/uploads` on read-only containers) | Local disk upload directory. |
| `MAX_UPLOAD_BYTES` | No | `5242880` | Max upload size in bytes (5 MiB default). |

### Client Build-Time Variable (`client`)

| Variable | Required for Separate Static Host | Example | Purpose |
| --- | --- | --- | --- |
| `VITE_API_ORIGIN` | Yes if client & API have different domains; leave **unset** when served behind Nginx proxy / Vite dev proxy | `https://skillbridge-api.onrender.com` | Prefixes REST API calls (`API_BASE_URL`) and Socket.IO connections (`getSocketOrigin()`). No trailing slash. |

---

## 3. Step-by-Step Free-Tier Deployment

### Step 1: Provision MongoDB Atlas Free Cluster
1. Create an **M0 Free** cluster in MongoDB Atlas (choose a region close to your container host).
2. Create a database user with read/write permissions on the `skillbridge` database.
3. Under **Network Access**, allow your container host's egress IPs (or `0.0.0.0/0` only for ephemeral demo IPs if static egress is unavailable, paired with a strong database password).
4. Copy the `mongodb+srv://...` connection string for `MONGODB_URI`.

### Step 2. Sync database indexes

Set the server environment variables listed above in your deployment environment. Run `npm run sync:indexes --workspace=server` from the repository root against the intended database.

The seed includes publicly documented passwords and an admin account. Use it only with isolated local data. For a hosted demo, create separate accounts with unique credentials.

### Step 3: Deploy the Container Server
1. Point your container host (Render / Fly.io / Railway) at `server/Dockerfile` (build context = repository root `.`).
2. Set all required server environment variables above, including `CLIENT_ORIGIN=https://<your-static-host-domain>`, `TRUST_PROXY=1`, `COOKIE_SECURE=auto`, and `NODE_ENV=production`.
3. Configure the provider's health check path to **`GET /health/ready`** (`GET /health` also reports process uptime).

### Step 4: Deploy the Static Client
1. Connect the repository to your static host:
   - **Root / working directory:** repository root
   - **Build command:** `npm ci && VITE_API_ORIGIN=https://<your-api-domain> npm run build --workspace=@skillbridge/client`
   - **Publish directory:** `client/dist`
2. Ensure the static host rewrites unmatched routes to `/index.html` (HTTP `200`) so deep React Router links like `/projects/<id>` or `/contracts/<id>` do not 404.
3. Verify `CLIENT_ORIGIN` on the server matches the exact static origin (`https://...`, no trailing slash).

---

## 4. Production Docker Compose (Single-Host Self-Hosted)

For single-VM hosting with Nginx serving `client/dist` and proxying `/api/*` and `/socket.io/*` same-origin:

```bash
# 1. Set JWT_SECRET, WEBHOOK_SECRET, CLIENT_ORIGIN (e.g. http://localhost:8080 or https://your-domain) in .env
# 2. Build and start MongoDB replica set (rs0), server (syncs indexes then starts API), and Nginx client
docker compose -f docker-compose.prod.yml up -d --build
```

In `docker-compose.prod.yml`:
- `mongo` boots `mongo:7` with `--replSet rs0 --bind_ip_all` and initializes `rs0` in its healthcheck.
- `server` runs `node server/dist/scripts/syncIndexes.js && exec node server/dist/index.js` with `RUN_WORKER_IN_PROCESS=true` by default (to split out `node server/dist/worker.js`, add a dedicated worker service and set `RUN_WORKER_IN_PROCESS=false`).
- `client` serves `client/dist` on host port `8080` (`nginx.conf`), proxying `/api/` and `/socket.io/` to `server:4000`.

---

## 5. Smoke-Test Checklist After Deployment

Run through these checks manually after every deploy:
- [ ] `GET /health` returns `200` `{ "success": true, "data": { "uptime": ..., "mongoState": 1 } }`.
- [ ] `GET /health/ready` returns `200` `{ "success": true, "data": { "status": "ready", "mongoState": 1 } }` (verifies Atlas connectivity).
- [ ] Open the client URL; reload `/projects` directly to confirm SPA rewrite fallback works without a 404.
- [ ] Register or log in (`POST /api/auth/login`), refresh the browser tab (`F5`), and verify silent refresh (`POST /api/auth/refresh` with `HttpOnly` cookie) keeps the user signed in.
- [ ] Search and filter on `/projects` (verifies `Project` text/compound indexes from `syncIndexes`).
- [ ] Submit a proposal as freelancer, accept it as client (verifies MongoDB replica set multi-document transaction creates the active contract and rejects competing proposals).
- [ ] Define a milestone, submit a deliverable URL, approve it, and run **Review payment** with a successful demo outcome (verifies immutable ledger + `PAYMENT_SUCCEEDED` timeline event).
- [ ] Open the contract chat panel in two browser sessions (client + freelancer), confirm **Live** WebSocket badge (`Socket.IO`), send a message, and confirm real-time delivery + **Read** receipt.
- [ ] Send `SIGTERM` to a test container or trigger redeploy and verify structured Pino logs confirm clean HTTP/Socket/MongoDB shutdown without unhandled rejections.

---

## 6. Horizontal Scaling Limits (Single-Instance Only Today)

Running more than **1** API container replica (`replicas > 1`) is **NOT safe** with the current architecture. Specifically:

| Component | File / Symbol | Why It Breaks Across Multiple Instances | What Must Change to Scale Horizontally |
| --- | --- | --- | --- |
| **Socket.IO rooms, presence, typing & message throttling** | `server/src/realtime/socketServer.ts` (`onlineUsers`, `typingByContract`, `messageTimestamps` Maps) | Each Node process holds its own in-memory `Map` and Socket.IO room registry. Users connected to Instance A will not receive chat/notifications emitted on Instance B, presence looks offline, and rate limits apply per-node only. | Attach `@socket.io/redis-adapter` backed by Redis Pub/Sub, move presence/typing/rate-limit counters into Redis with TTLs, and configure sticky sessions on the load balancer if long-polling fallback is enabled. |
| **Project listing LRU cache** | `server/src/modules/projects/projectListCache.ts` (`projectListCache`) | Cached `GET /api/projects` responses live inside each process's heap. Calling `projectListCache.invalidate()` on Instance A after posting/editing/accepting a project leaves stale search results cached up to 30s (`TTL_MS`) on Instance B. | Replace per-process `LRUCache` with Redis caching plus pub/sub invalidation (or cache-aside with short TTL / consistent version keys). |
| **HTTP rate limiters** | `server/src/modules/auth/auth.routes.ts` (`registerLimiter`, `loginLimiter`, `refreshLimiter` via `express-rate-limit`) | Default `MemoryStore` tracks IP hit counts locally per process. With *N* replicas, an attacker gets *N* × the configured limit per IP window. | Configure `express-rate-limit` with a shared `rate-limit-redis` store backed by Redis. |
| **In-process background worker & daily cron** | `server/src/index.ts`, `server/src/modules/jobs/job.worker.ts` (`JobWorker`, `node-cron`) | Although `BackgroundJob` claiming uses atomic MongoDB `findOneAndUpdate` locks, running `RUN_WORKER_IN_PROCESS=true` on *N* API replicas runs *N* independent `node-cron` daily analytics schedulers and adds *N*× polling queries against MongoDB. | Keep `RUN_WORKER_IN_PROCESS=false` on API containers (as already configured in `docker-compose.prod.yml`) and run a separate worker deployment with a single cron scheduler / distributed lock (`cron` leader election or dedicated scheduler). |
| **Local disk file uploads** | `server/src/modules/uploads/` (`LocalDiskStorageProvider`) | Uploaded files written to Instance A's local `UPLOAD_DIR` return `404`/missing file when download hits Instance B. | Implement a shared object-storage `StorageProvider` (AWS S3, Cloudflare R2, or GCS) with signed URLs or streamed reads. |
