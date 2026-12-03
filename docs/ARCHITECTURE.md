# Architecture

## Overview

```
app/  (pages, route handlers)     parse input with zod → call a service → render or map the result
  │
src/services/                     business rules, authorization, transactions
  │   OrderService · ProvisioningService · AuthService
  │
src/repositories/                 the only code that runs database queries
  │
Prisma (src/generated/prisma) ──► PostgreSQL
```

**Data model:**

```
User 1─* Order 1─* Mailbox
            1─* AuditLog *─1 User (actor; null for the worker)
```

- **`Order`:** `domain`, `provider` (google|microsoft), `mailboxCount` (1–50), `status` and `idempotencyKey`.
- **`Mailbox`:** `position` (1..N), `address` (`mailbox{N}@{domain}`), `status` and `lastError`.
  - `position` gives a stable display order. Sorting by address would put `mailbox10` before `mailbox2`.
- **`AuditLog`:** `fromStatus` (null when the order is created), `toStatus`, `actorType` (user|system) and `actorUserId`.
  - The id auto-increments, so two entries written in the same millisecond keep their order.

The five design patterns below each say **where** the pattern lives, **why** it was chosen, and one **alternative that was rejected**.

---

## 1. State machine for order status

**Where**
- [src/domain/orderStateMachine.ts](../src/domain/orderStateMachine.ts): a pure function over an explicit transition table, `assertTransition()` / `canTransition()`.
- [src/services/OrderService.ts](../src/services/OrderService.ts): `transition()`, the only code that changes `orders.status`.
- [src/repositories/orderRepository.ts](../src/repositories/orderRepository.ts): `updateStatusIfCurrent()`, a compare-and-set update.
- Tests: [tests/unit/orderStateMachine.test.ts](../tests/unit/orderStateMachine.test.ts) checks every status pair for every actor (48 cases).

| From         | To           | Allowed actor   |
| ------------ | ------------ | --------------- |
| PENDING      | PROVISIONING | system (worker) |
| PROVISIONING | ACTIVE       | system          |
| PROVISIONING | FAILED       | system          |
| FAILED       | PENDING      | admin (retry)   |

Anything else throws `InvalidTransitionError` (409). A listed transition attempted by the wrong actor throws `ForbiddenError` (403).

`OrderService.transition()` runs one transaction that does four things:
1. Reads the order.
2. Asserts the transition against the table.
3. Updates with `WHERE id = ? AND status = <from>`. If another writer changed the status first, it gets 0 rows and throws 409 instead of overwriting.
4. Inserts the `AuditLog` row.

If the audit insert fails, the status change rolls back; a test covers this. Callers that already hold a transaction (the worker claim, retry and stale recovery) pass it in, so their extra writes commit atomically with the status change.

**Why**
- All the rules sit in one small table that can be read at a glance. Because the function is pure, every combination can be tested without a database.
- The table records *who* may make each change as well as *which* changes are valid, so "admin retry only" is a rule in the table, not an `if` statement in an endpoint.
- Making `transition()` the only way to change status means every change gets its audit row in the same transaction.
- The UI calls `canTransition()` to decide whether to show the Retry button, so there's no second copy of the rule.

**Rejected alternative: status checks spread across the service methods and endpoints** (`if (order.status === "FAILED") …` in the retry handler, and similar checks in the worker). With only four transitions it looks simpler. But the rules end up scattered, the actor checks drift apart, and nothing guarantees each change is audited.

A state-machine library (XState) was also considered and rejected: it's a heavy dependency for four transitions.

---

## 2. Strategy pattern for mailbox providers

**Where**
- [src/providers/MailboxProvider.ts](../src/providers/MailboxProvider.ts): the interface, `provisionMailbox(address) → { ok } | { ok: false, error }`.
- [src/providers/mockProvider.ts](../src/providers/mockProvider.ts): `GoogleProvider` and `MicrosoftProvider`, which share a mock base class.
  - The delay (`PROVIDER_DELAY_MS`) and failure rate (`PROVIDER_FAILURE_RATE`) are validated with zod.
  - The random source and the sleep function can be passed in.
- [src/providers/providerFactory.ts](../src/providers/providerFactory.ts): maps `order.provider` to an implementation with an exhaustive `switch`.
- The factory is used by [src/services/ProvisioningService.ts](../src/services/ProvisioningService.ts).

**Why**
- The worker doesn't know or care which provider it's calling. Adding a real Google or Microsoft integration means one new class and one more `case`.
- Tests pass in a fake provider (always fail, fail one address, throw, slow), so the worker's success, partial-failure, retry and concurrency behaviour can be tested deterministically, without real APIs.
- Expected failures come back as values (`{ ok: false }`). Unexpected ones (a throw) are caught by the worker and treated the same way, so provisioning never crashes midway.

**Rejected alternative: provider-specific code inline in the worker** (`if (order.provider === "google") { … } else { … }`). Each new provider would grow the worker, provider code would mix with queue logic, and the worker couldn't be tested without stubbing modules.

---

## 3. Repository and service layers

**Where**
- **`app/`:** routes such as [app/api/orders/route.ts](../app/api/orders/route.ts), and pages. They only parse input with zod ([src/validation/orderSchemas.ts](../src/validation/orderSchemas.ts)), call a service, and render or map the result.
  - [src/http/handlers.ts](../src/http/handlers.ts) wraps every route handler with `withErrorHandling`.
- **[src/services/](../src/services/):** business rules, authorization and transaction boundaries.
- **[src/repositories/](../src/repositories/):** the only code that runs Prisma queries.
  - Each function takes a `Db`, which is either the client or an open transaction ([src/db/prisma.ts](../src/db/prisma.ts)), so a service can combine several repository calls in one transaction.

The rules each layer enforces:
- **Authorization lives in services.**
  - A customer asking for another customer's order gets `NotFoundError`, so order ids can't be probed.
  - `list()` always limits customers to their own orders.
  - `listAllOrders()` is admin-only.
  - `assertCanCreateOrders()` allows customers only.
- **The service returns what the UI needs to decide**, such as `canRetry`, the mailbox `summary` and `inProgress`. Components only render.
- **Errors:** services throw typed `AppError` subclasses ([src/errors/](../src/errors/)). `toErrorResponse()` is the one place that turns them into `{ error: { code, message, details? } }` with 400/401/403/404/409.
  - Unknown errors become a generic 500, and their details are logged but never sent to the client.
  - Unknown `/api` paths return the same JSON shape ([app/api/[...path]/route.ts](../app/api/[...path]/route.ts)).

**Why**
- Each rule lives in exactly one place. The services can be tested against a real database without HTTP.
- The routes stay thin enough that a mistake in them is easy to spot in review.
- Passing `Db` explicitly makes transaction boundaries visible in the code: "order + mailboxes + audit row in one transaction" is a single `$transaction` call in the service.

**Rejected alternative: Prisma calls directly in route handlers and Server Actions.** It's less code for a CRUD app, but authorization and transaction logic get duplicated in every handler, and CLAUDE.md forbids it.

A generic `BaseRepository<T>` was also rejected: Prisma is already typed, and a generic layer would add indirection without value.

---

## 4. Queue and worker with `FOR UPDATE SKIP LOCKED`

**Where**
- [src/repositories/orderRepository.ts](../src/repositories/orderRepository.ts):
  - `lockPendingIds()`:
    ```sql
    SELECT id FROM orders WHERE status = 'PENDING'
    ORDER BY created_at, id LIMIT 1
    FOR UPDATE SKIP LOCKED
    ```
  - `lockStaleProvisioningIds()`
- [src/services/ProvisioningService.ts](../src/services/ProvisioningService.ts): `claimNext()`, `provisionOrder()`, `drain()` and `recoverStaleOrders()`.
- [src/worker/index.ts](../src/worker/index.ts): the process, which polls every `WORKER_POLL_INTERVAL_MS` (3s). It supports `--once`, and on SIGINT/SIGTERM it finishes the current order before exiting.
- [scripts/start-all.mjs](../scripts/start-all.mjs): runs the web app and the worker in one container, for Render's free tier.
- Test: two workers, each with its own connection pool, process 10 orders at the same time. Each order is claimed exactly once (by audit count), and each mailbox address is provisioned exactly once. See [tests/integration/provisioningService.test.ts](../tests/integration/provisioningService.test.ts).

**How it works**
1. **Claim (one short transaction):** lock one PENDING row with `SKIP LOCKED`, `transition(PENDING→PROVISIONING)` and move the order's PENDING mailboxes to PROVISIONING. Once committed, no other worker can see the order as PENDING.
2. **Provision (outside any transaction):** call the provider for each PROVISIONING mailbox, at most `WORKER_MAILBOX_CONCURRENCY` (5) at a time ([src/lib/concurrency.ts](../src/lib/concurrency.ts)).
   - No lock is held during these slow calls.
   - Each result is written compare-and-set (`WHERE status = 'PROVISIONING'`).
3. **Finish:** the order becomes ACTIVE if every mailbox is ACTIVE, otherwise FAILED, and the per-mailbox results are kept.
4. **Retry (admin):** FAILED→PENDING. Only FAILED mailboxes go back to PENDING, so ACTIVE ones are never provisioned twice.
5. **Crash recovery:** on every poll, orders that have been in PROVISIONING longer than `WORKER_STALE_AFTER_MS` (5 min) are locked with `SKIP LOCKED`.
   - Their unfinished mailboxes become FAILED ("worker interrupted"), and the order becomes FAILED, so it can be retried.
   - Because mailbox updates are compare-and-set, a worker that wakes up late can't overwrite what recovery did.

**Why**
- **Postgres is already the source of truth,** so using it as the queue needs no extra infrastructure. It also avoids the dual-write problem: you can't end up with an order saved but no job queued for it, because the order row *is* the job.
- **`SKIP LOCKED` lets any number of workers run at once** without blocking each other or taking the same row.
- **Claiming one order at a time keeps locks short** and spreads the work fairly between workers.

**Rejected alternative: a dedicated queue such as Redis/BullMQ or SQS.** It's the right tool at scale, but here it would add a second system to run, plus an outbox or two-phase step to keep the queue in sync with the database. That's more moving parts than the task needs.

Plain `FOR UPDATE` without `SKIP LOCKED` was also rejected: a second worker would wait on the locked row instead of moving on to the next order.

---

## 5. Idempotency key for order creation

**Where**
- [prisma/schema.prisma](../prisma/schema.prisma): `@@unique([userId, idempotencyKey])` on `Order`.
- [src/services/OrderService.ts](../src/services/OrderService.ts), `create()`:
  1. Look up `(userId, key)`. If an order exists, return it.
  2. Otherwise insert the order, its N mailboxes and the creation audit row in **one transaction**.
  3. If the unique constraint fires (Prisma `P2002`), a parallel request won the race, so return its order instead.
- [app/api/orders/route.ts](../app/api/orders/route.ts): the `Idempotency-Key` header is required. It returns 201 for a new order and 200 for a repeated key.
- [app/orders/new/CreateOrderForm.tsx](../app/orders/new/CreateOrderForm.tsx): one key per form instance, so a double-click or a resubmit sends the same key.
- Test: 10 parallel creates with the same key produce 1 order, 3 mailboxes and 1 audit row, with exactly one `created: true` ([tests/integration/orderService.test.ts](../tests/integration/orderService.test.ts)).

**Why**
- The database constraint is what actually guarantees "never a duplicate" when requests race. The lookup first is only a fast path for the common retry case.
- Scoping keys per user means two customers can't collide with each other's keys.

**Rejected alternative: check-then-insert in application code**, or a key cache in memory or Redis with a TTL. Both leave a race window between the check and the insert (or between app instances), which is exactly the double-submit case this exists to prevent.

Storing whole responses per key (Stripe-style) was also not done. Following the spec ("a repeat returns the existing order"), a repeated key returns the original order even if the request body is different.

---

## Other decisions

- **Authentication:** passwords are hashed with bcrypt (`bcryptjs`, which needs no native build on Windows).
  - An unknown email and a wrong password give the same error, and an unknown email is still compared against a dummy hash, so both take similar time.
  - The iron-session cookie is encrypted, httpOnly and `sameSite=lax`, `secure` in production, and lasts 8 hours. It stores only the user id; the user is re-read on each request.
  - There's no sign-up; users come from the seed.
- **CSRF:** the `sameSite=lax` cookie isn't sent on cross-site POSTs, and the JSON APIs need `Content-Type: application/json`, which forces a CORS preflight from other origins.
- **Rendering:** `cacheComponents` (Partial Prerendering) is on. Anything that reads the session streams in inside `<Suspense>`: the header and each page through `app/loading.tsx`.
  - `withErrorHandling` calls `unstable_rethrow`, so Next.js signals like `redirect()` and `notFound()` aren't turned into 500s.
- **Hosted database:** Prisma's interactive transactions get 10s to start and 30s to run ([src/db/prisma.ts](../src/db/prisma.ts)), because the defaults were too tight for a remote database.

See the README's **Known limitations** section for what this design doesn't cover.
