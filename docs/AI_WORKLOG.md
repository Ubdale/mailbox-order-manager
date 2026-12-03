# AI work log

This project was built on 2026-12-03 by Claude Code (Claude Opus 5.5), working with the repository owner. It records:
- how the work was split up
- what the owner decided
- what went wrong and how it was fixed
- what was verified, and how

## How we worked

- The owner wrote `CLAUDE.md`, covering the stack, layering rules, correctness requirements and working style.
- Before each phase, the AI proposed a short plan and waited for approval. Anything the spec didn't cover was asked as a question, not assumed.
- Each logical step got its own commit. After each phase, `npm run typecheck && npm test` was run and failures were fixed. Phases 2–4 were the exception: no database was available, so their integration tests could only run in Phase 5 (see below).

## Decisions made by the owner

| Topic | Decision |
| --- | --- |
| Auth | Email and password (bcrypt), session in an httpOnly cookie, roles customer and admin. Seed 1 admin and 2 customers. The AI picked iron-session over NextAuth because it's simpler for credentials-only login. |
| Order fields | `domain`, `provider` (google or microsoft), `mailboxCount` (1–50), `idempotencyKey`, plus a `Mailbox` table |
| Mailbox addresses | Generated as `mailbox1..N@domain` |
| Mock providers | Delay on every call, about 20% random failure, both configurable through env |
| Mailbox statuses | PENDING, PROVISIONING, ACTIVE, FAILED. The order is ACTIVE only if all mailboxes succeed, otherwise FAILED, and the per-mailbox results are kept. |
| Retry | Admin only. Re-provisions only the FAILED mailboxes. |
| Audit on creation | Yes: none → PENDING, with the customer as actor |
| Worker transitions | System only (the AI's proposal, approved) |
| Errors | `UnauthorizedError` (401) added as a 5th error type |
| Worker concurrency | Up to 5 mailboxes in parallel per order |
| Worker crash | Option (b): fail stale PROVISIONING orders so an admin can retry them. The AI runs this check on every poll instead of only at startup, so a running worker also cleans up after a crashed one. This change was reported to the owner. |
| Order creation | Customers only |
| UI | Customer list, create form and detail page. Admin list with filters, pagination and retry. |
| Database | Docker wasn't available on the dev machine, so the owner provided a Neon Postgres. |
| Prisma agent skills | `prisma init` installed agent skill files; the owner chose to gitignore them. |

## Timeline

### Phase 0: Scaffold
- Next.js 16.5, strict TypeScript, Prisma 7.10, zod 4, Vitest 5, docker-compose (Postgres 17 plus a `mailbox_test` database).
- npm picked a Prisma 8 **release candidate** for the CLI next to a 7.10 client. The AI pinned both to 7.10.1.
- `@types/node@20` conflicted with Vitest's peer dependencies. The AI bumped it to `^24` to match the Node version in use.
- `prisma init` also downloaded agent skill files (`.claude/skills`, `.agents`, `.windsurf`, `skills-lock.json`), which nobody asked for. The AI left them out of git and asked the owner, who chose to gitignore them.
- `.gitattributes` forces LF line endings. Git on the dev machine converts to CRLF by default.

### Phase 1: Domain
- The state machine is an explicit table plus `assertTransition` and `canTransition`. `AppError` has 4 subclasses, with `toErrorResponse` as the only mapper.
- **Problem:** every test suite failed with "Vitest failed to find the current suite".
  - **Cause:** under Git Bash the working directory was `e:\test` (lowercase drive), while Vitest normalized its root to `E:`. Node loaded two copies of Vitest. Confirmed by comparing runs from both drive-letter cases.
  - **Fix:** [scripts/vitest.mjs](../scripts/vitest.mjs) upper-cases the drive letter before starting Vitest, and all test scripts go through it.

### Phase 2: Data layer
- Docker turned out not to be installed: no binary, no WSL. The migration was generated from the schema without a database (`prisma migrate diff --from-empty`) so work could continue.
- **Two ordering bugs, caught while writing the tests and fixed before the migration was applied anywhere:**
  - All mailboxes of an order are inserted in one statement, so they share a `created_at`, and sorting by it is undefined. Sorting by address puts `mailbox10` before `mailbox2`. **Fix:** a `position` column.
  - Audit rows written in the same millisecond have no reliable order when the tiebreaker is a random UUID. **Fix:** a BIGSERIAL id.
- Integration tests refuse to run unless the database name contains `test`, because they empty all tables between tests.

### Phase 3: Services, providers, auth
- In zod 4, `z.email().trim()` checks the email format *before* trimming, so `" Admin@Example.com "` was rejected. **Fix:** `z.string().trim().toLowerCase().pipe(z.email())`.
- Next's type augmentation makes `NODE_ENV` required on `NodeJS.ProcessEnv`, which broke the env-parsing tests. **Fix:** accept `Record<string, string | undefined>` instead.

### Phase 4: Worker
- `FOR UPDATE SKIP LOCKED` claim, stale-order recovery, and compare-and-set mailbox updates so a late worker can't overwrite recovery.
- **The AI's own test bug:** one assertion in the two-workers test could never fail. It built a Set of `address#index`, which is unique by construction. **Fix:** each order gets its own domain, so every address is globally unique, and the test asserts the Set of addresses has 20 entries.

### Phase 5: API, UI, and the first real database
- The owner provided a Neon database. Before anything else, the AI checked that `neondb` was empty, so the migration couldn't collide with existing tables. It used the direct host instead of `-pooler`, because Prisma migrations need session-level locks. It created a separate `neondb_test` database for the integration tests. The URL with its password is only in the gitignored `.env`.
- **First run of the Phase 2–4 integration tests: 32 of 33 passed.** The failure was the two-workers test: "Unable to start a transaction in the given time".
  - **Cause:** the round trip to Neon is about 240ms (measured). Two fresh connection pools doing TLS and authentication took longer than Prisma's default 2s limit for starting a transaction.
  - **Fix:** `createPrismaClient()` sets `transactionOptions: { maxWait: 10s, timeout: 30s }` for the app, the worker and the tests. The integration test timeout went to 120s.
- **`next build` failed:** the scaffold enabled `cacheComponents`, and reading `cookies()` in the root layout blocked prerendering. **Fix:** the session-dependent header streams inside `<Suspense>`, and `app/loading.tsx` gives each page a Suspense boundary.
- **`withErrorHandling` swallowed Next.js control-flow signals.** The build log showed a prerender bailout turned into a logged 500. **Fix:** call `unstable_rethrow(err)` before mapping the error.
- **A fresh clone would fail typecheck,** because `PageProps` and `LayoutProps` only exist after `next typegen`. **Fix:** `npm run typecheck` runs `next typegen` first.
- **Manual run against the real app** (`next start` plus `npm run worker -- --once`):
  - A wrong password got 401 in the agreed format. The cookie was httpOnly, and Secure in production mode.
  - The same Idempotency-Key gave **201, then 200**, for one order.
  - The worker hit a random failure on one of 3 mailboxes, so the order became FAILED with 2 of 3 ACTIVE.
  - A customer retry got **403**. The admin retry moved the order to PENDING, and the next worker run provisioned **only the failed mailbox**, making the order ACTIVE. The audit log showed all 6 transitions with the right actors.
  - Admin filters worked. A customer on `/admin/orders` got the 403 page, and a request without a session redirected to `/login`.

### Phase 6: Docs
- README, this log and ARCHITECTURE.md, then a check on a fresh clone (results below).

### After launch: Render deployment and sign-up
- **Hosting:** Render, because Vercel can't run the long-lived worker. The owner asked for a free setup. Render's free tier has no background workers, so `scripts/start-all.mjs` runs the web app and the worker in one free web service.
  - A local test killed the worker to check that the web app stops with it. The first version **failed**: on Windows, npm and the shell sat between the launcher and the real processes, so the stop signal never reached the web app. The fix starts both processes directly with Node, and the test then passed.
- **First deploy errors**, all configuration:
  - A missing `SESSION_SECRET`: the service was created by hand, not from the Blueprint.
  - A 500 on login, which went away once the environment variables were set.
  - "Invalid credentials" for an email that wasn't a seeded user.
- **Sign-up page**, at the owner's request (a new requirement):
  - `/signup` and `POST /api/auth/signup` create **customer** accounts only.
  - Passwords need at least 8 characters, and a taken email gets a 400 on the email field.
  - The user is logged in right after signing up.
  - 6 new tests, including one confirming that `role: "admin"` in the request body is ignored. 140 tests pass.

## Verification status at the end

- `npm run typecheck`, `npm run lint` and `npm run build` are clean.
- `npm test`: 140 tests in 11 files pass against the Neon database (unit and integration), as of the sign-up change.

## Clean-clone check

The repo was cloned from GitHub into an empty folder, and the README was followed step by step on Windows 11 with Node 24, using the "your own Postgres" option (Neon):

| Step | Result |
| --- | --- |
| `npm ci` | 518 packages; Prisma Client generated by postinstall |
| `cp .env.example .env`, then set the 2 database URLs and `SESSION_SECRET` | done |
| `npx prisma migrate deploy` | No pending migrations (already applied) |
| `npx prisma db seed` | 1 admin + 2 customers, re-run safely |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm run build` | compiled; 13 of 13 routes generated |
| `npm test` | 11 files, 134 tests passed |

The Docker option (`docker compose up -d`) could not be checked, because Docker wasn't available on this machine.
