# AI work log

This project was built by the repository owner working with **Claude Code (Claude Opus 5.5)** in a single session, 2026-12-03 to 2026-12-04, on Windows 11 with Node 24.

Everything below comes from that session and from `git log`. Facts that couldn't be checked from those sources (session start, active time, the live deployment) were supplied by the owner and are marked "per the owner".

## Planning approach

- **Rules first.** Before any code, the owner pasted a `CLAUDE.md` with:
  - the stack;
  - non-negotiable architecture rules: layers, a pure state machine, every status change audited in one transaction, a Strategy for providers, typed errors;
  - correctness requirements: idempotency key, `SKIP LOCKED`, valid transitions, authorization in services;
  - a working style: *"Before coding a phase, propose a short plan and wait for approval"*, small commits, `npm run typecheck && npm test` after each phase, and *"Never invent requirements. Ask if something is unclear."*
- **Plan, then approve, then build, one phase at a time.** Claude proposed a phased plan and listed the open questions. The owner answered them, and each phase started only after an explicit "approved". Questions that came up mid-phase (mailbox status values, retry scope, worker concurrency, crash recovery, who may create orders) went to the owner, not to assumptions.
- **Verification per phase.** Typecheck, lint and tests ran after each phase. Real-database tests were held back until a database existed (see Phase 5), and the reports said so explicitly instead of claiming success.
- **A final phase with its own plan:** remove out-of-scope features, audit against the spec, write the docs, then check a fresh clone.

## Key prompts

These are quoted from the session, and shortened where marked with `[…]`.

1. **Rules:** the pasted `CLAUDE.md` described above.
2. **Answers and plan corrections:**
   > *"Answers (from the spec): 1. Auth: real login with seeded users (email + password, hashed with bcrypt), session in an httpOnly cookie. […] 2. Order fields: domain, provider (google|microsoft), mailboxCount (1–50), idempotencyKey. Add a Mailbox table […] 4. UI is required: customer order list, create form, order detail (per-mailbox status + audit log); admin list with status + provider filters, pagination, retry button. 5. Worker: polls every 3s by default, plus a `--once` flag […] Plan gaps to add: Mailbox table, admin filters + pagination, and the final docs phase […]"*
3. **Design decisions in one line:**
   > *"approved, parallel 5, option b"*
   
   This meant up to 5 mailboxes in parallel per order, and failing orders left stuck in PROVISIONING after a crash.
4. **Changing infrastructure when Docker wasn't available:**
   > *"approved, customers only and use this db: postgresql://neondb_owner:[redacted]@ep-green-lab-[…].neon.tech/neondb?[…]"*
5. **The final phase:**
   > *"We're in the final phase. Propose a short plan first, wait for my OK, then do these one at a time with a separate commit for each: 1. Remove public signup. […] 2. Audit against the spec. […] 6. Clean-clone check. […]"*

## Times Claude was wrong, and how it was corrected

| # | What went wrong | Caught by | Fix |
|---|---|---|---|
| 1 | **The first plan had gaps.** It had no `Mailbox` table, no admin status and provider filters or pagination, and no docs phase. | **Owner** (*"Plan gaps to add: …"*) | Added to the plan before coding. The Mailbox table landed in Phase 2 (`19a29ee`), filters and pagination in Phase 5 (`7fe4e15`), and docs in Phase 6. |
| 2 | **Business logic in components.** `/admin/orders` and `/orders/new` checked `user.role` themselves, `OrdersTable` showed Retry based on `status === "FAILED"`, and the detail page counted mailbox statuses. This broke the "no business logic in components" rule. | **Owner's spec audit** in the final phase. Claude named the role checks in its plan, and the owner confirmed moving them. | `404cc1c`, `2c65cd0`, `34b1ded`: the service now owns `listAllOrders()`, `assertCanCreateOrders()`, `canRetry` and the mailbox summary. |
| 3 | **Scope creep: public sign-up.** When the owner couldn't log in, Claude offered to add a sign-up page and built it on request (`88edac1`). The spec asks for seeded users only. | **Owner** (final phase, step 1) | Removed in `d5e06e2`. |
| 4 | **The admin password was shown on the public login page.** The UI redesign (`5e65068`) added a "demo accounts" box. Claude flagged the risk when shipping it. | **Owner** decided to remove it | Removed in `d5e06e2`. The logins are now only in the README. |
| 5 | **Windows Vitest drive-letter bug.** Every suite failed with "Vitest failed to find the current suite". The cause: under Git Bash the working directory was `e:\test`, but Vitest normalized its root to `E:`, so Node loaded Vitest twice. | **Claude**, while verifying Phase 1 (not the owner) | `d53f4c9`: [scripts/vitest.mjs](../scripts/vitest.mjs) upper-cases the drive letter, and every test script goes through it. |

Other mistakes Claude made and fixed itself before committing:
- **Unstable sort order** in two places: mailboxes sorted by a shared `created_at`, and audit rows tie-broken by a random UUID. Fixed with a `position` column and a BIGSERIAL id, before the migration was applied anywhere (`19a29ee`).
- **A test that could never fail** in the two-workers test: it built a Set of `address#index`, which is unique by construction. Fixed by giving each order its own domain and asserting the Set of real addresses (`da730eb`).
- **zod 4 checked the email format before trimming,** so `" Admin@Example.com "` was rejected. Fixed with `string().trim().toLowerCase().pipe(z.email())` (`c249103`).
- **`withErrorHandling` swallowed Next.js control-flow signals,** turning a prerender bailout into a logged 500. Fixed with `unstable_rethrow` (`7370600`).
- **The first free-tier launcher failed its own kill test** (`22b6f02`): on Windows, npm and the shell sat between the launcher and the real processes, so killing the worker left the web app running. Fixed by starting `next` and `tsx` directly with Node, before the commit.
- **Prisma's 2s transaction-start limit** failed on cold connections to Neon (about 240ms per round trip, measured). Fixed by raising `maxWait`/`timeout` (`ab1c7b5`).

## Timeline (from commit timestamps, +05:00)

Each phase runs from the last commit of the previous phase to its own last commit. These spans include time spent waiting for the owner's replies and approvals, so they measure elapsed time, not active work.

| Phase | Commits | Ended | Duration |
|---|---|---|---|
| 0. Scaffold (Next.js, Prisma, Vitest, compose, CLAUDE.md, LF endings) | `9081865` → `8aa305c` | 12-03 18:05 | 10 min (session started ~17:55, per the owner) |
| 1. Domain (state machine, errors, Vitest fix) | `d53f4c9` → `a3eb99f` | 12-03 18:52 | 46 min |
| 2. Data layer (schema, migration, seed, repositories) | `e446f5c` → `cef4dd3` | 12-03 18:59 | 8 min |
| 3. Services, providers, auth | `23bc478` → `4364cad` | 12-03 19:05 | 5 min |
| 4. Worker (SKIP LOCKED, concurrency, crash recovery) | `02e37ad` → `da730eb` | 12-03 19:12 | 8 min |
| 5. API + UI, first real database (Neon), first integration test run | `ab1c7b5` → `7fe4e15` | 12-03 23:06 | 3 h 54 min (mostly waiting for a database; Docker wasn't installed). Its 4 commits all have the time 23:06: see the note below. |
| 6. Docs + first clean-clone check | `51ecf35` → `b154222` | 12-03 23:15 | 9 min |
| After launch: Render blueprint (free tier), sign-up, UI redesign | `797e71c` → `5e65068` | 12-03 23:44 | 29 min |
| Final phase: remove sign-up, spec audit fixes, README, ARCHITECTURE, this log, clean-clone check | `d5e06e2` → this commit | 12-04 00:19 | 35 min |

- **Why Phase 5's four commits share 23:06 and the UI commit is large.** Phase 5 (API routes and UI) was written while there was no database yet, so the integration tests couldn't run. Once Neon was connected and the full suite passed against it for the first time, the work was committed back to back, split into four logical steps (`ab1c7b5` DB timeout fix, `c8900d6` customers-only rule, `7370600` API routes, `7fe4e15` UI). `7fe4e15` touches 21 files (+844 / −113) because it adds every page together: login, the customer order list, the create form, order detail and the admin list, plus the shared components and styles.
- **Total elapsed from the session start (12-03 ~17:55) to the end of the final phase (12-04 00:19):** about **6 h 24 min**, including idle time.
- **Phase 5, active vs waiting:** about **90 min** of active work, per the owner. The rest was waiting: installing Docker, setting up Neon, and a break.
- **Outside the session:** GitHub repo and Render setup took about **20 min**, per the owner.

### Time vs the 4-hour cap

Total active time was about **4.5 h**, per the owner. That's over the 4-hour cap because the Windows and Prisma 7 setup issues cost time, and because a Render deployment and UI polish were added beyond the spec.

To stay within 4 hours, the owner would have cut the work that came after the core spec was done:
- the UI redesign (`5e65068`);
- the Render deployment (`797e71c`, `22b6f02`), keeping the app local-only;
- the sign-up detour (`88edac1`), later reverted in `d5e06e2`.

## What the owner decided

| Topic | Decision |
|---|---|
| Auth | Email and password (bcrypt), httpOnly session cookie, roles customer and admin; seed 1 admin + 2 customers. Claude picked iron-session over NextAuth as simpler for credentials-only login. |
| Order and mailbox model | `domain`, `provider`, `mailboxCount` (1–50), `idempotencyKey`. A `Mailbox` table with addresses `mailbox1..N@domain`. |
| Mailbox outcome | The order is ACTIVE only if every mailbox succeeds, otherwise FAILED, and the per-mailbox results are kept. |
| Retry | Admin only. Re-provisions only the FAILED mailboxes. |
| Audit | Order creation is logged too (none → PENDING, by the customer). |
| Worker | Polls every 3s, `--once` flag, up to 5 mailboxes in parallel, stale PROVISIONING orders become FAILED (option b). |
| Errors | `UnauthorizedError` (401) added as a 5th error type. |
| Who creates orders | Customers only. |
| Database | Neon Postgres (`neondb`, plus `neondb_test` for integration tests). Docker wasn't installed at first. |
| Hosting | Render (it can run the long-lived worker, Vercel can't), on the free tier, with the web app and worker in one service. |
| Scope | Public sign-up removed and the login-page demo hint removed (final phase). |

## Verification

- **Tests:** 139 tests in 11 files pass against Neon (unit and integration), as of `e5a38c3`, and again on a fresh clone of `7d0b8a7`. That includes the 10-request idempotency race and the two-worker `SKIP LOCKED` test.
- **Manual end-to-end runs** against `next start` and `npm run worker -- --once`:
  - the same Idempotency-Key gave 201, then 200, for one order;
  - one mailbox failed at random, so the order became FAILED;
  - a customer retry got 403; the admin retry re-provisioned only the failed mailbox, and the order became ACTIVE;
  - the audit log showed all 6 transitions with the right actors.
- **Screenshots:** every page was checked in Edge through Playwright after the UI redesign.
- **Live deployment:** the owner reports that admin and customer login work on Render. The deployed commit is `fd5b219`. Claude saw the Render deploy only through screenshots and logs the owner pasted (a missing `SESSION_SECRET`, then a login 500 that went away once the env vars were set).
- **Clean-clone check:** see below.

## Clean-clone check (final phase)

Claude cloned the pushed `main` (`7d0b8a7`) into an empty temp folder and followed the README in order. The whole run took **369 s (about 6 min)**.

| README step | Result |
|---|---|
| `git clone`, `npm ci` | OK. 518 packages, and the Prisma client was generated by `postinstall`. |
| `docker compose up -d` | **Skipped in this run, then verified in a second run (see "Docker run" below).** Docker Desktop wasn't installed yet. As the owner instructed (option b), this run used the Neon databases instead (`neondb` and `neondb_test`), copied into `.env` in place of the compose URLs. |
| `cp .env.example .env`, set `SESSION_SECRET` | OK |
| `npx prisma migrate deploy` | OK. "No pending migrations", because the Neon DB was already migrated, so a fresh migrate wasn't exercised here (the Docker run below covers it). |
| `npx prisma db seed` | OK. 1 admin and 2 customers. |
| `npm run typecheck`, `npm run lint` | OK, no errors. |
| `npm test` | **139 passed (11 files)** |
| `npm run dev` | `/login` 200; admin login via `POST /api/auth/login` 200; `/signup` 404; `/api/nope` gives the JSON 404. |
| `npm run worker -- --once` | Exit code 0 |

There was one false start. The first clone ran against stale code, because 8 final-phase commits hadn't been pushed yet (it showed 140 tests, with sign-up still in). Claude pushed them and ran the check again. No README or code changes were needed.

The temp clone, including its `.env` with the database password, was deleted afterwards.

### Docker run (12-04)

After Claude installed WSL 2 and Docker Desktop on the owner's request (`wsl --install`, `winget install Docker.DockerDesktop`, then a restart), Claude cloned `main` again (`0ca5bfb`) and followed the README exactly, with the `.env.example` defaults unchanged apart from `SESSION_SECRET`. This time no Neon was involved. Setup and tests took **172 s**.

| README step | Result |
|---|---|
| `git clone`, `npm ci` | OK. 518 packages. |
| `docker compose up -d` | **OK.** Docker 29.10.1, Compose v5.8.1. `mailbox-postgres` (Postgres 17) became healthy, and the init script created both `mailbox` and `mailbox_test`. |
| `cp .env.example .env`, set `SESSION_SECRET` | OK. The default database URLs worked as-is. |
| `npx prisma migrate deploy` | OK. All migrations applied to an **empty** database, which the Neon run hadn't tested. |
| `npx prisma db seed` | OK. 1 admin and 2 customers. |
| `npm run typecheck`, `npm run lint` | OK, no errors. |
| `npm test` | **139 passed (11 files) in 21 s** against local Postgres. |
| `npm run dev` | `/login` 200. |
| Customer login (`alice@example.com`) | OK. Creating an order (`acme.com`, Google, 3 mailboxes) returned 201, repeating the same `Idempotency-Key` returned 200, and the `/orders` page returned 200. |
| `npm run worker` (polling mode) | It picked up the order within one poll: all 3 mailboxes became ACTIVE, and the order became ACTIVE. The audit log showed `none → PENDING → PROVISIONING → ACTIVE`. |
| Admin login (`admin@example.com`) | OK. The admin list showed the order, and the `/admin/orders` page returned 200. |

Nothing failed, so no README or code changes were needed. Afterwards `docker compose down -v` removed the container and its volume, and the clone was deleted.
