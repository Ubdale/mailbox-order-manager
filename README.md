# Mailbox Order Manager

- **Demo video:** _TODO: add link_
- **Live app:** https://mailbox-order-manager.onrender.com. It runs on Render's free tier, so the first request after it has been idle can take **about 30 seconds** while the service wakes up.

Customers order business mailboxes (Google Workspace or Microsoft 365) for their domain. A background worker provisions the mailboxes through a provider, and admins see every order and can retry failed ones.

- **Providers:** they are **mocks**. They add a delay to each call and fail at random. No real accounts are created.
- **Stack:** Next.js 16 (App Router), strict TypeScript, PostgreSQL and Prisma 7, zod, iron-session and Vitest.
- **More docs:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (design patterns and trade-offs) and [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md) (how it was built).

## Prerequisites

- **Node.js 22.13 or newer** (developed on Node 24) and npm
- **Docker** with Docker Compose, for PostgreSQL
- **Git**

## Setup (about 5 minutes)

```bash
# 1. Get the code and install dependencies (also generates the Prisma client)
git clone https://github.com/Ubdale/mailbox-order-manager.git
cd mailbox-order-manager
npm ci

# 2. Start PostgreSQL 17 on localhost:5432.
#    This creates two databases: "mailbox" (app) and "mailbox_test" (integration tests).
docker compose up -d

# 3. Create .env from the template
cp .env.example .env
```

Then set `SESSION_SECRET` in `.env` to a random string of at least 32 characters:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The database URLs in `.env.example` already match `docker compose`.

```bash
# 4. Create the tables and the seeded users
npx prisma migrate deploy
npx prisma db seed
```

### Environment variables (`.env`)

| Variable                     | Default    | Purpose                                                                     |
| ---------------------------- | ---------- | --------------------------------------------------------------------------- |
| `DATABASE_URL`               | (required) | App and worker database                                                     |
| `TEST_DATABASE_URL`          | (required) | Integration-test database. Its name must contain `test`, because it's emptied on every run |
| `SESSION_SECRET`             | (required) | Session cookie encryption key, 32 or more characters                        |
| `PROVIDER_FAILURE_RATE`      | `0.2`      | Chance (0–1) that one mock provider call fails                              |
| `PROVIDER_DELAY_MS`          | `2000`     | Simulated latency per mock provider call                                    |
| `WORKER_POLL_INTERVAL_MS`    | `3000`     | How often the worker checks for PENDING orders                              |
| `WORKER_MAILBOX_CONCURRENCY` | `5`        | Maximum provider calls in flight for one order                              |
| `WORKER_STALE_AFTER_MS`      | `300000`   | An order stuck in PROVISIONING this long (after a worker crash) is marked FAILED |

## Run

Run these in two terminals:

```bash
npm run dev       # the app on http://localhost:3000
npm run worker    # the background worker; it polls every 3s (Ctrl+C to stop)
```

`npm run worker -- --once` processes everything that is PENDING, then exits.

### Seeded logins

These are for development only.

| Role     | Email               | Password      |
| -------- | ------------------- | ------------- |
| admin    | `admin@example.com` | `admin123`    |
| customer | `alice@example.com` | `customer123` |
| customer | `bob@example.com`   | `customer123` |

There is no sign-up; users come from the seed.

### Two-minute demo

1. Log in as **alice@example.com** and click **New order**. Enter `acme.com`, Google Workspace and 5 mailboxes.
2. The order page shows PENDING, then PROVISIONING, then ACTIVE or FAILED, and it refreshes itself while the worker runs.
3. Each mailbox has its own status. If any mailbox fails (about 20% of calls do), the order is FAILED, and the failed mailboxes show their error.
4. Log in as **admin@example.com** and open **All orders**. Filter by status `FAILED` and click **Retry**. Only the failed mailboxes are provisioned again.
5. The **Activity** section on the order page is the audit log. It shows every status change, who made it and when.

To force an outcome, start the worker with `PROVIDER_FAILURE_RATE=0` (everything succeeds) or `PROVIDER_FAILURE_RATE=1` (everything fails).

## Tests

```bash
npm run typecheck          # prisma generate + next typegen + tsc
npm test                   # unit + integration (needs the mailbox_test database)
npm run test:unit          # no database needed
npm run test:integration
npm run lint
```

The integration tests run against a real Postgres. They cover:
- order creation that can be safely repeated, including 10 requests racing with the same key;
- two workers running at once never processing the same order;
- a status change rolling back when its audit write fails;
- retry provisioning only the failed mailboxes;
- recovery of orders abandoned by a crashed worker;
- authorization, and the API's status codes and error format.

## API

All responses are JSON. Errors always look like `{ "error": { "code", "message", "details?" } }`. The session is an httpOnly cookie set by `POST /api/auth/login`.

| Method | Path                    | Who      | Notes                                                                                                |
| ------ | ----------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| POST   | `/api/auth/login`       | anyone   | `{ email, password }`                                                                                |
| POST   | `/api/auth/logout`      | anyone   | 204                                                                                                  |
| GET    | `/api/auth/me`          | user     | current user                                                                                         |
| GET    | `/api/orders`           | user     | customers get their own orders; admins get all. `?status=&provider=&page=&pageSize=`                 |
| POST   | `/api/orders`           | customer | `Idempotency-Key` header is required. `{ domain, provider, mailboxCount }`. Returns 201 for a new order, 200 for a repeated key |
| GET    | `/api/orders/:id`       | user     | order, mailboxes, audit log, summary, `canRetry`                                                     |
| POST   | `/api/orders/:id/retry` | admin    | FAILED → PENDING; only the failed mailboxes are provisioned again                                    |

Status codes: 400 validation error, 401 not logged in or wrong credentials, 403 not allowed, 404 not found (another customer's order is also 404), 409 invalid status transition.

## Known limitations

- **Mock providers:** nothing creates real mailboxes, and there's no secure way to store provider credentials yet.
- **No sign-up, password reset or user management.** Users come from the seed. There's no rate limiting on login.
- **Page status codes:** page-level redirects (to `/login`) and the admin-only 403 page come back as HTTP 200, followed by a client-side redirect or error page, because those pages stream their content. API routes return the correct status codes.
- **Worker:** it polls every 3s instead of being notified, and it handles one order at a time. To go faster, run more workers. If a worker crashes, its order stays PROVISIONING for up to `WORKER_STALE_AFTER_MS` (5 min) before it's marked FAILED for retry.
- **Free hosting:** the live demo runs the web app and the worker in one free Render service (see below). It sleeps after about 15 minutes idle, and so does the worker, so pending orders wait until someone opens the site.

## Deploy (Render, free)

[render.yaml](render.yaml) is a Render Blueprint for one free web service that runs both the web app and the worker, using [scripts/start-all.mjs](scripts/start-all.mjs).

1. In Render, go to **New → Blueprint** and pick this repo.
2. Enter `DATABASE_URL`. For Neon, use the direct host without `-pooler`, because Prisma migrations need session-level locks. `SESSION_SECRET` is generated for you.
3. Deploy. Migrations run on every start. Seed once with `npx prisma db seed` against the same database.

## Troubleshooting

- **Every test fails with "Vitest failed to find the current suite" on Windows.** Run tests through `npm test`, not `npx vitest`. The scripts start Vitest through [scripts/vitest.mjs](scripts/vitest.mjs), which fixes a lowercase drive letter (`e:\...`) that otherwise makes Node load Vitest twice.
- **Port 5432 is already in use.** Another Postgres is running. Stop it, or change the host port in `docker-compose.yml` and in both URLs in `.env`.
- **Integration tests are slow against a hosted database.** Each test makes many round trips, so from far away (about 250ms per query) the suite takes a few minutes. Against local Docker it takes seconds.
- **The worker logs `tick failed` with a connection error.** The database is unreachable. The worker keeps retrying on every poll.
