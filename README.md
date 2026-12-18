# SkillBridge · From first brief to final delivery

A café owner needs a menu illustrated. An artist has a free week. SkillBridge is a freelance marketplace where they can meet, agree on a price, share drafts and approve the finished work.

Clients can post a project and compare proposals, or order a fixed-price service directly. Freelancers can offer their skills across 14 categories, from translation and photography to bookkeeping and web development. Every contract has its own chat, delivery history and payment record.

![SkillBridge sign-in screen with a bridge at sunset](docs/skillbridge.png)

**Built with** React, TypeScript, Tailwind CSS, TanStack Query, Express, Socket.IO and MongoDB.

## Run locally

Use Node.js 24, npm and Docker Compose. Start with ports 27017, 4000 and 5173 free. If you already have a MongoDB replica set, set its URI in `server/.env` and skip the Docker command. Transactions require a replica set.

1. Copy [server/.env.example](server/.env.example) to `server/.env`. Keep the local payment mode set to `simulated`. Replace the two placeholder secrets with separate random strings.
2. From the repository root, run the commands below. Wait for the replica set to elect a primary before syncing indexes.

```sh
npm ci
docker compose up -d
npm run sync:indexes --workspace=server
npm run seed --workspace=server
npm run dev
```

3. Open [SkillBridge](http://localhost:5173/login). The [interactive API docs](http://localhost:4000/api/docs) run alongside the server.

The seed adds 10,000 sample projects and six gigs. It preserves existing records, so use a fresh local database to see the latest sample listings. The demo wallet moves virtual rupees. No gateway keys or payment details are needed.

## Try a project

Sign in as the client and freelancer in separate browser profiles. Post a brief, send a proposal and accept it. Add a milestone, share a delivery link in the contract and approve the work. Try a simulated payment, then check the freelancer’s payment history.

For a shorter walkthrough, order **Build a responsive React landing page** from the demo freelancer. See the [demo guide](docs/demo-script.md) for more.

## Local demo accounts

Created by `npm run seed --workspace=server` ([seed.ts](server/src/seed.ts)):

| Role | Email | Password |
| --- | --- | --- |
| **Client** | `demo-client@skillbridge.local` | `DemoClient123!` |
| **Freelancer** | `demo-freelancer@skillbridge.local` | `DemoFreelancer123!` |
| **Admin** | `demo-admin@skillbridge.local` | `DemoAdmin123!` |

*(Do not seed predictable demo accounts into environments holding real user data.)*

## Development commands

| Command | Description |
| --- | --- |
| `npm run dev` | Starts Express/Socket.IO server (`:4000`) and Vite React client (`:5173`) |
| `npm run lint` | Runs ESLint across `server/src`, `client/src`, and `e2e` |
| `npm run typecheck` | Runs strict `tsc --noEmit` on both server and client |
| `npm run build` | Builds `server/dist` and `client/dist` |
| `npm test` | Runs the Vitest unit and integration suites (`MongoMemoryReplSet`) |
| `npm run test:e2e` | Runs Playwright Chromium E2E test suite |
| `npm run benchmark:search --workspace=server` | Re-runs the `autocannon` + `explain()` 10k-project search benchmark |

Install Chromium with `npx playwright install chromium` before the first browser test. Playwright uses ports 4184 and 5184. Use a dedicated test database if you set `MONGODB_URI` in your shell.

## How it works

Clients can post projects, review proposals and hire a freelancer. Freelancers can publish fixed-price gigs or respond to projects. Each agreement has milestones, chat, reviews and a payment history. Admins can review disputes.

The React client talks to an Express API backed by MongoDB. Socket.IO handles live messages and notifications. MongoDB transactions protect proposal acceptance and payment updates. Amounts are stored in paise.

The app uses a simulated wallet by default. The optional Razorpay integration has automated tests using a mocked gateway. Freelancer payouts and gateway refunds need separate processing.

See the [demo guide](docs/demo-script.md) for a walkthrough and the [deployment guide](docs/deployment.md) for hosting notes. The API reference is available at `/api/docs` when the server is running.

## Simulated checkout

Simulation is the default. Sign in as a client and open **Payments → Add demo funds**. The server stores the virtual balance and top-up history in MongoDB. Each deposit has a unique request ID so retries credit the wallet once.

After approving a delivery, select **Review payment** in the contract or **Pay** in the milestone summary. Wallet payments debit the client's demo funds and credit the freelancer in a single transaction. Demo card and UPI simulate an external funding source and credit the freelancer directly. All three methods use the amount saved on the approved milestone.

Choose **Pending** to try manual confirmation or cancellation from transaction history. **Declined** and **Timeout** record a failed attempt. **Delayed success** waits for the demo provider before settlement. Open a paid transaction to print its receipt. An admin can issue a simulated refund from the contract receipt, returning funds to the client's demo wallet.

## Razorpay checkout

The default `PAYMENT_MODE=simulated` uses the internal ledger. To try Razorpay, use a separate test database and configure the server environment using [server/.env.example](server/.env.example). For Docker Compose, supply the same values to Compose.

1. Set `PAYMENT_MODE=razorpay`, `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` using a Razorpay test key pair. Set `RAZORPAY_WEBHOOK_SECRET` to the secret configured for the webhook. Keep all secrets on the server.
2. Configure automatic capture and subscribe to `payment.captured` at `https://<public-api-host>/api/payments/webhooks/razorpay`. See [Razorpay Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook validation](https://razorpay.com/docs/webhooks/validate-test/).
3. Run `npm run sync:indexes --workspace=server` against the configured database, then restart the API. Publish a gig or use a demo listing, order it as a client, submit the delivery as the freelancer, and approve it as the client.
4. Choose **Pay with Razorpay**. The server creates an INR order using the approved milestone amount. Reopening checkout resumes the stored order. The server verifies the checkout signature and records success when the signed capture event matches the order, amount and currency. The contract panel refreshes while capture is pending.

Gateway payments go to the configured merchant account. Freelancer payouts and gateway refunds require separate processing. Admin dispute decisions update contract status. The dashboard wallet tracks simulated payments only. Keep demo, gateway test and live databases separate.
