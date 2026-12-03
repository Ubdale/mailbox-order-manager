@AGENTS.md

# CLAUDE.md — Mailbox Order Manager

## Stack
- Next.js (App Router) + strict TypeScript (`"strict": true`, no `any`)
- PostgreSQL via Prisma (migrations + seed), docker-compose for Postgres
- zod for all input validation
- Vitest for unit + integration tests

## Architecture rules (non-negotiable)
- Layers: `app/` (routes/UI) -> `src/services/` (business logic) -> `src/repositories/` (DB access) -> Prisma.
- Route handlers and components ONLY: parse input with zod, call a service, map the result to a response. No business logic, no direct Prisma calls.
- State machine lives in `src/domain/orderStateMachine.ts` as a pure function with an explicit transition table. Nothing else may change order status directly.
- Every status change goes through `OrderService.transition()` which writes the status change AND an `AuditLog` row in ONE transaction.
- Providers: `MailboxProvider` interface in `src/providers/`, with `GoogleProvider` and `MicrosoftProvider` mocks (Strategy pattern). A factory picks one by `order.provider`.
- Errors: throw typed `AppError` subclasses (ValidationError, NotFoundError, InvalidTransitionError, ForbiddenError). One helper maps them to `{ error: { code, message, details? } }` with the right HTTP status.

## Correctness requirements
- Idempotent order creation: client sends an `Idempotency-Key`; unique constraint on (userId, idempotencyKey); a repeat returns the existing order, never a duplicate.
- Worker safety: claim orders with `SELECT ... FOR UPDATE SKIP LOCKED` inside a transaction and move them PENDING -> PROVISIONING atomically. Two workers running at once must never process the same order.
- Valid transitions only: PENDING->PROVISIONING, PROVISIONING->ACTIVE, PROVISIONING->FAILED, FAILED->PENDING (admin retry only).
- Authorization is checked in services: customers can see only their own orders.

## Product decisions (confirmed by the user)
- Auth: email + password login (bcrypt hashes via `bcryptjs`), session in an httpOnly cookie via iron-session. Roles: `customer`, `admin`. Seed 1 admin + 2 customers.
- Order fields: `domain`, `provider` (google|microsoft), `mailboxCount` (1–50), `idempotencyKey`. A `Mailbox` table (orderId, address, status) backs per-mailbox status on the order detail page.
- Mock providers: delay per call (`PROVIDER_DELAY_MS`), random failure (`PROVIDER_FAILURE_RATE`, default ~0.2). Both injectable so tests can force 0% / 100%.
- UI: customer order list, create form, order detail (per-mailbox status + audit log); admin list with status + provider filters, pagination, retry button.
- Worker: polls every 3s by default (`WORKER_POLL_INTERVAL_MS`); `--once` flag for tests and the demo.
- Final docs: README that works on a clean clone, `docs/ARCHITECTURE.md`, `docs/AI_WORKLOG.md`.

## Working style
- Before coding a phase, propose a short plan and wait for approval.
- Small commits, one per logical step, with clear messages.
- After each phase: run `npm run typecheck && npm test` and fix the failures.
- Never invent requirements. Ask if something is unclear.
- Don't edit migrations that have already been applied; create a new one.

## Commands
- `docker compose up -d` — start Postgres (also creates the `mailbox_test` database for integration tests)
- `npx prisma migrate dev` / `npx prisma db seed`
- `npm run dev` — app; `npm run worker` — background worker
- `npm test` — tests; `npm run typecheck`

## Gotchas
- Prisma 7: config is in `prisma.config.ts` (not `package.json`); the client is generated into `src/generated/prisma` (gitignored) and needs the `@prisma/adapter-pg` driver adapter.
- Next.js 16 differs from older versions: check `node_modules/next/dist/docs/` before using an API.
