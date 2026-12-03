# Mailbox Order Manager

Customers order business mailboxes (Google Workspace or Microsoft 365) for a domain. A background worker provisions the mailboxes through a provider. Admins see every order and can retry failed ones.

- **Stack:** Next.js 16 (App Router), strict TypeScript, PostgreSQL and Prisma 7, zod, iron-session and Vitest.
- **Providers:** the Google and Microsoft providers are **mocks**. They add a delay to each call and fail at random. No real accounts are created.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works and why, and [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md) for how it was built.

## Prerequisites

- **Node.js 22.13 or newer.** It was developed on Node 24.
- **PostgreSQL 14 or newer**, one of:
  - **Docker** (simplest): `docker compose up -d` starts Postgres 17 and creates both databases.
  - **A hosted or local Postgres** (Neon, Supabase, a native install and so on). You need two databases: one for the app and one for the integration tests.

## Setup

```bash
git clone https://github.com/Ubdale/mailbox-order-manager.git
cd mailbox-order-manager
npm ci                      # also runs `prisma generate`
cp .env.example .env        # then edit .env (see below)
```

Set `SESSION_SECRET` in `.env` to a random value of at least 32 characters:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Database option A: Docker

```bash
docker compose up -d        # Postgres on localhost:5432, databases "mailbox" and "mailbox_test"
```

The default `DATABASE_URL` and `TEST_DATABASE_URL` in `.env.example` already point at these databases.

### Database option B: Your own Postgres

1. Put your connection string in `DATABASE_URL`.
2. Create a second, empty database for the tests. Its name **must contain `test`**; the test setup refuses to empty any other database.

   ```sql
   CREATE DATABASE mailbox_test;
   ```

3. Put its URL in `TEST_DATABASE_URL`.

> **Neon or other poolers:** use the **direct** host, without `-pooler`, for both URLs. Prisma migrations use session-level locks, which don't work through a transaction pooler.

### Migrate and seed

```bash
npx prisma migrate deploy   # apply migrations
npx prisma db seed          # 1 admin + 2 customers (safe to re-run)
```

| Role     | Email               | Password      |
| -------- | ------------------- | ------------- |
| admin    | `admin@example.com` | `admin123`    |
| customer | `alice@example.com` | `customer123` |
| customer | `bob@example.com`   | `customer123` |

These are development credentials only. Anyone can also create their own **customer** account on `/signup`. Admin accounts come only from the seed.

## Run

Use two terminals:

```bash
npm run dev                 # app on http://localhost:3000
npm run worker              # background worker, polls every 3s (Ctrl+C to stop)
```

`npm run worker -- --once` processes everything PENDING, then exits. It's handy for demos and scripts.

### Two-minute demo

1. Log in as **alice@example.com** and go to **New order**. Enter `acme.com`, Google and 5 mailboxes.
2. The order detail page shows the order as PENDING. With the worker running, it moves to PROVISIONING and then to ACTIVE or FAILED. The page refreshes itself while the order is in progress.
3. Each mailbox has its own status. If any mailbox fails (about 20% of calls by default), the whole order becomes FAILED, and the failed mailboxes show the error.
4. Log out, log in as **admin@example.com** and open **All orders**. Filter by status `FAILED` and click **Retry**. Only the failed mailboxes are provisioned again.
5. The **Audit log** on the order page lists every status change, with who made it and when.

To force an outcome, start the worker with `PROVIDER_FAILURE_RATE=1` (everything fails) or `PROVIDER_FAILURE_RATE=0` (everything succeeds).

## Environment variables

| Variable                     | Default    | Purpose                                                                  |
| ---------------------------- | ---------- | ------------------------------------------------------------------------ |
| `DATABASE_URL`               | (required) | App and worker database                                                  |
| `TEST_DATABASE_URL`          | (required) | Integration-test database (name must contain `test`; emptied on each run) |
| `SESSION_SECRET`             | (required) | Session cookie encryption key, 32 or more characters                     |
| `PROVIDER_FAILURE_RATE`      | `0.2`      | Chance (0–1) that one mock provider call fails                           |
| `PROVIDER_DELAY_MS`          | `2000`     | Simulated latency per mock provider call                                 |
| `WORKER_POLL_INTERVAL_MS`    | `3000`     | How often the worker looks for PENDING orders                            |
| `WORKER_MAILBOX_CONCURRENCY` | `5`        | Maximum provider calls in flight for one order                           |
| `WORKER_STALE_AFTER_MS`      | `300000`   | An order stuck in PROVISIONING this long (crashed worker) is marked FAILED |

## Tests and checks

```bash
npm run typecheck           # prisma generate + next typegen + tsc
npm test                    # unit + integration (integration needs TEST_DATABASE_URL)
npm run test:unit           # no database needed
npm run test:integration
npm run lint
npm run build
```

What the integration tests cover:
- Idempotent creation when 10 requests race with the same key.
- Two workers running at once, each with its own connection pool, never process the same order.
- A status change rolls back if its audit write fails.
- Retry provisions only the failed mailboxes.
- Orders abandoned by a crashed worker are recovered.
- Authorization rules and the API's status codes and error format.

## API

All responses are JSON. Errors always look like `{ "error": { "code", "message", "details?" } }`. The session is an httpOnly cookie set by `/api/auth/login`.

| Method | Path                      | Who      | Notes                                                                                       |
| ------ | ------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| POST   | `/api/auth/signup`        | anyone   | `{ email, password }` (8+ characters). Creates a **customer** and logs in. 201, or 400 if the email is taken |
| POST   | `/api/auth/login`         | anyone   | `{ email, password }`                                                                       |
| POST   | `/api/auth/logout`        | anyone   | 204                                                                                         |
| GET    | `/api/auth/me`            | user     | current user                                                                                |
| GET    | `/api/orders`             | user     | customers get their own orders; admins get all. `?status=&provider=&page=&pageSize=`        |
| POST   | `/api/orders`             | customer | `Idempotency-Key` header is required. `{ domain, provider, mailboxCount }`. Returns 201 for a new order, 200 for a repeated key |
| GET    | `/api/orders/:id`         | user     | order, mailboxes, audit log, `canRetry`                                                     |
| POST   | `/api/orders/:id/retry`   | admin    | FAILED → PENDING                                                                            |

Status codes: 400 validation error, 401 not logged in or wrong credentials, 403 not allowed, 404 not found (another customer's order is also 404), 409 invalid status transition.

## Deploy to Render (free)

[render.yaml](render.yaml) is a Render Blueprint for **one free web service** that runs both the web app and the worker. Render's free tier has no background workers, so [scripts/start-all.mjs](scripts/start-all.mjs) starts both processes in one container. If either one exits, both stop and Render restarts the service. (Vercel isn't an option for the worker, because it doesn't run long-lived processes.)

1. In Render, go to **New → Blueprint** and pick this repository.
2. When asked, enter `DATABASE_URL`. Use the **direct** connection string (for Neon, the host without `-pooler`). `SESSION_SECRET` is generated for you.
3. Deploy. Migrations run on every start (when already up to date, this does nothing). Seed once from your machine, pointing at the same database: `npx prisma db seed`.

The region is `ohio`, to sit next to a Neon `us-east-2` database.

**Free-tier trade-off:** the service sleeps after about 15 minutes without visitors, and the worker sleeps with it. Orders created before it went to sleep are provisioned once someone opens the site again (the first load takes about a minute). If an order was cut off mid-provisioning, it is marked FAILED after `WORKER_STALE_AFTER_MS` and can be retried.

To keep the worker always on, use a paid plan: `plan: starter`, a separate `type: worker` service running `npm run worker`, and `preDeployCommand: npx prisma migrate deploy`.

## Troubleshooting

- **Every test fails with "Vitest failed to find the current suite" on Windows.** Run tests through `npm test`, not `npx vitest`. The npm scripts start Vitest through [scripts/vitest.mjs](scripts/vitest.mjs), which fixes a lowercase drive letter (`e:\...`) that otherwise makes Node load Vitest twice.
- **Integration tests are slow or time out against a hosted database.** Each test makes many round trips. From far away (about 250ms per query), the full suite takes a few minutes. Transactions get 10s to start and 30s to run, and each integration test may take up to 120s.
- **`DATABASE_URL is not set` or `SESSION_SECRET must be set...`:** check `.env`.
- **The worker logs `tick failed` with a connection error:** the database is unreachable. The worker keeps retrying on every poll.
