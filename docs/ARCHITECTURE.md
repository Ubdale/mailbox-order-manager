# Architecture

## Layers

```
app/  (pages, route handlers)     parse input with zod → call a service → map the result
  │
src/services/                     business rules, authorization, transactions
  │   OrderService, ProvisioningService, AuthService
  │
src/repositories/                 the only code that runs database queries
  │
Prisma (src/generated/prisma) ──► PostgreSQL
```

Supporting modules:

| Path                             | What it holds                                                               |
| -------------------------------- | --------------------------------------------------------------------------- |
| `src/domain/`                    | Pure types and the order state machine. No I/O.                             |
| `src/errors/`                    | `AppError` subclasses and `toErrorResponse()`, the only error-to-HTTP mapper |
| `src/providers/`                 | `MailboxProvider` strategy, the Google and Microsoft mocks, and the factory |
| `src/validation/`                | zod schemas shared by routes and pages                                      |
| `src/auth/`                      | iron-session cookie helpers and page guards                                 |
| `src/http/`                      | `withErrorHandling` and body/query parsing for route handlers              |
| `src/worker/index.ts`            | worker process: poll loop, `--once`, graceful shutdown                     |

Route handlers and pages contain no business logic and never touch Prisma. Each repository function takes a `Db`, which is either the Prisma client or an open transaction. That lets a service combine several repository calls in one transaction.

## Data model

```
User 1─* Order 1─* Mailbox
            1─* AuditLog *─1 User (actor, null for the worker)
```

- **`Order`:** `domain`, `provider` (google|microsoft), `mailboxCount` (1–50), `status` and `idempotencyKey`.
  - `UNIQUE (user_id, idempotency_key)` makes creation idempotent.
  - The index on `(status, created_at)` serves the worker's claim query and the admin status filter.
  - The index on `(user_id, created_at)` serves the customer's list.
- **`Mailbox`:** `position` (1..N), `address` (`mailbox{N}@{domain}`), `status` and `lastError`.
  - `position` gives a stable display order. Sorting by address would put `mailbox10` before `mailbox2`.
- **`AuditLog`:** `fromStatus` (null when the order is created), `toStatus`, `actorType` (user|system) and `actorUserId`.
  - The id auto-increments, so two entries written in the same millisecond keep their order.

## Order state machine

`src/domain/orderStateMachine.ts` is a pure function over an explicit table:

| From         | To           | Allowed actor            |
| ------------ | ------------ | ------------------------ |
| PENDING      | PROVISIONING | system (worker)          |
| PROVISIONING | ACTIVE       | system                   |
| PROVISIONING | FAILED       | system                   |
| FAILED       | PENDING      | admin (retry)            |

Anything else throws `InvalidTransitionError` (409). An allowed transition attempted by the wrong actor throws `ForbiddenError` (403). The UI uses `canTransition()` to decide whether to show the retry button.

**`OrderService.transition()` is the only code that changes `orders.status`.** It runs one transaction that does four things:

1. Reads the order.
2. Asserts the transition against the table.
3. Runs a compare-and-set update: `UPDATE … WHERE id = ? AND status = <from>`. If another writer changed the status first, it gets 0 rows and throws 409 instead of overwriting.
4. Inserts the `AuditLog` row.

If the audit insert fails, the status change rolls back; a test covers this. Callers that already hold a transaction (the worker claim, retry and stale recovery) pass it in, so their own extra writes commit atomically with the status change.

Mailbox statuses are PENDING, PROVISIONING, ACTIVE and FAILED. They are set by the worker, by retry and by recovery. The order becomes ACTIVE only if every mailbox is ACTIVE, otherwise FAILED, and the per-mailbox results are kept either way.

## Idempotent order creation

The client sends `Idempotency-Key`. The UI generates one key per form instance, so a double-click or a resubmit sends the same key.

1. Look up `(userId, key)`. If an order exists, return it (HTTP 200).
2. Otherwise insert the order, its N mailboxes and the creation audit row in **one transaction** (HTTP 201).
3. If two requests race past step 1, the unique constraint rejects the second insert (Prisma error `P2002`). The service catches that and returns the order the first request created.

A test fires 10 parallel creates with the same key. The result is 1 order, 3 mailboxes and 1 audit row, and exactly one response says `created: true`.

A repeated key returns the original order even if the body is different. The spec says to "return the existing order", so the request body isn't compared.

## Worker

`ProvisioningService`, run by `npm run worker`, repeats this cycle on every poll (every 3s by default):

1. **Recover stale orders:** in one transaction, lock orders that have been in PROVISIONING longer than `WORKER_STALE_AFTER_MS` (5 min), using `FOR UPDATE SKIP LOCKED`. Their mailboxes still in PROVISIONING become FAILED ("worker interrupted"), and the order moves PROVISIONING→FAILED, so an admin can retry it.
2. **Drain:** repeatedly claim one order and provision it until none are left:
   - **Claim (one transaction):**
     ```sql
     SELECT id FROM orders WHERE status = 'PENDING'
     ORDER BY created_at, id LIMIT 1
     FOR UPDATE SKIP LOCKED
     ```
     Then `transition(PENDING→PROVISIONING)` and move the order's PENDING mailboxes to PROVISIONING, all in the same transaction. A second worker running at the same time skips the locked row and picks a different order. Once committed, the order is no longer PENDING, so no other worker can claim it.
   - **Provision (outside the transaction):** call the provider for each PROVISIONING mailbox, at most `WORKER_MAILBOX_CONCURRENCY` (5) at a time. No row lock is held during these slow calls. Each result is written compare-and-set (`WHERE status = 'PROVISIONING'`), so a worker that wakes up after recovery has already failed its order can't overwrite the result. A provider that throws counts as a failed mailbox.
   - **Finish:** `transition(PROVISIONING→ACTIVE or FAILED)`.

A test runs two workers on 10 orders at once, each worker with its own connection pool, as two processes would have. Every order is claimed exactly once, according to the audit log, and every mailbox address is provisioned exactly once.

**Retry:** an admin moves the order FAILED→PENDING and resets **only FAILED mailboxes** to PENDING, in one transaction. ACTIVE mailboxes are left alone, so the next run provisions only what failed.

**Shutdown:** on SIGINT or SIGTERM, the worker finishes the current order and then exits. If an order is cut off anyway, for example by `kill -9`, stale recovery handles it.

## Providers (Strategy)

```ts
interface MailboxProvider {
  readonly name: "google" | "microsoft";
  provisionMailbox(address: string): Promise<{ ok: true } | { ok: false; error: string }>;
}
```

- `GoogleProvider` and `MicrosoftProvider` share a mock base class. It waits `PROVIDER_DELAY_MS`, then fails with probability `PROVIDER_FAILURE_RATE`.
- The env values are validated with zod. The random source and the sleep function can be passed in, so tests are deterministic.
- `createProviderFactory()` maps `order.provider` to an implementation with an exhaustive `switch`.
- Adding a real provider means one new class and one more `case`.

## Authentication and authorization

- **Login:** bcrypt check (`bcryptjs`, the same algorithm as bcrypt in pure JS, so there's no native build on Windows). An unknown email and a wrong password give the same error, and an unknown email is still compared against a dummy hash so both take similar time.
- **Session:** an iron-session cookie, `mailbox_session`. It is encrypted, httpOnly and `sameSite=lax`, `secure` in production, and lasts 8 hours. It stores **only the user id**; the user and role are re-read on every request, so role changes and deletions take effect immediately.
- **Authorization is enforced in services:**
  - A customer who asks for someone else's order gets `NotFoundError`, not 403, so order ids can't be probed.
  - `list` always limits customers to their own orders, whatever filters they pass.
  - Only customers can create orders.
  - Only admins can retry; the state machine enforces it.
- **CSRF:** the `sameSite=lax` cookie isn't sent on cross-site POSTs. The JSON APIs also require `Content-Type: application/json`, which forces a CORS preflight from other origins.

## Errors

The services throw `ValidationError` (400), `UnauthorizedError` (401), `ForbiddenError` (403), `NotFoundError` (404) and `InvalidTransitionError` (409). `toErrorResponse()` turns them, and any `ZodError`, into `{ error: { code, message, details? } }`. Validation errors list each problem as `{ path, message }`. Unknown errors are logged and returned as a generic 500, so internals never reach the client.

`withErrorHandling` wraps every route handler. It calls `unstable_rethrow` first, so that Next.js signals like `redirect()` and `notFound()` and prerender bailouts are not turned into 500s.

## UI rendering

`cacheComponents` (Partial Prerendering) is on. Pages prerender a static shell. Anything that reads the session cookie streams in inside `<Suspense>`: the header's user and nav, and each page through `app/loading.tsx`. The order detail page refreshes itself every 3s while the order is PENDING or PROVISIONING.

## Decisions and trade-offs

- **One order per claim.** Each worker takes one order at a time and provisions its mailboxes in parallel. This is simple, fair between workers, and the lock time stays short. To go faster, run more workers or raise the mailbox concurrency.
- **Polling, not LISTEN/NOTIFY.** A 3s poll is simple and works through any connection setup.
- **When an order counts as stale:** "in PROVISIONING for longer than X", using `orders.updated_at`, which only status changes touch. X (5 min) is far above the worst normal case: 50 mailboxes at 5 in parallel and 2s each is about 20s.
- **Mailbox status isn't driven by a state machine.** Only the order's status is audited, as the spec requires. Mailbox updates are guarded by compare-and-set instead.

## Known limitations

- The providers are mocks. Nothing creates real mailboxes, and there's no secure way to store provider credentials yet.
- Page-level redirects (to `/login`) and the admin-only "403" page come back as **HTTP 200** with a client-side redirect or error page, because those pages stream their content. API routes return the correct status codes.
- Self-service sign-up creates **customers** only, and any `role` in the request body is ignored. Admins come from the seed. There's no email verification, password reset or user management, and no rate limiting on login or sign-up.
- A crashed worker's order stays PROVISIONING for up to `WORKER_STALE_AFTER_MS`, plus one poll interval, before recovery fails it.
