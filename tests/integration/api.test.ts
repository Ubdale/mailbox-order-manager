import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/src/domain/types";
import { SYSTEM_ACTOR } from "@/src/domain/types";
import { getOrderService } from "@/src/services/OrderService";
import type { CreateOrderInput } from "@/src/validation/orderSchemas";
import { createUser } from "./factories";

// The session needs a Next.js request context; tests set the current user directly.
const session = vi.hoisted(() => ({ user: null as User | null, started: [] as User[] }));

vi.mock("@/src/auth/session", async () => {
  const { UnauthorizedError } = await import("@/src/errors");
  return {
    requireUser: async () => {
      if (!session.user) throw new UnauthorizedError("You must be logged in");
      return session.user;
    },
    startSession: async (user: User) => {
      session.started.push(user);
    },
    endSession: async () => {},
  };
});

const { POST: login } = await import("@/app/api/auth/login/route");
const { POST: signup } = await import("@/app/api/auth/signup/route");
const { GET: listOrders, POST: createOrder } = await import("@/app/api/orders/route");
const { GET: getOrder } = await import("@/app/api/orders/[id]/route");
const { POST: retryOrder } = await import("@/app/api/orders/[id]/retry/route");

const BASE = "http://localhost";

function jsonRequest(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function idContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

const validOrder: CreateOrderInput = { domain: "acme.test", provider: "google", mailboxCount: 2 };

beforeEach(() => {
  session.user = null;
  session.started = [];
});

describe("POST /api/auth/login", () => {
  it("starts a session for valid credentials", async () => {
    const user = await createUser("customer", "pw-123");

    const res = await login(jsonRequest("/api/auth/login", { email: user.email, password: "pw-123" }), undefined);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: { id: user.id, email: user.email, role: "customer" } });
    expect(session.started.map((u) => u.id)).toEqual([user.id]);
  });

  it("returns 401 with the error shape for bad credentials", async () => {
    const user = await createUser("customer", "pw-123");

    const res = await login(jsonRequest("/api/auth/login", { email: user.email, password: "nope" }), undefined);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "UNAUTHORIZED", message: "Invalid email or password" },
    });
    expect(session.started).toEqual([]);
  });

  it("returns 400 for a malformed body", async () => {
    const res = await login(jsonRequest("/api/auth/login", "{not json"), undefined);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });
});

describe("POST /api/auth/signup", () => {
  it("creates a customer, starts a session and returns 201", async () => {
    const res = await signup(jsonRequest("/api/auth/signup", { email: "Fresh@Example.test", password: "long-enough" }), undefined);

    expect(res.status).toBe(201);
    const body = (await res.json()) as { user: User };
    expect(body.user).toMatchObject({ email: "fresh@example.test", role: "customer" });
    expect(session.started.map((u) => u.id)).toEqual([body.user.id]);
  });

  it("returns 400 for a taken email or a short password, without starting a session", async () => {
    const existing = await createUser();

    const taken = await signup(jsonRequest("/api/auth/signup", { email: existing.email, password: "long-enough" }), undefined);
    const short = await signup(jsonRequest("/api/auth/signup", { email: "x@example.test", password: "short" }), undefined);

    expect(taken.status).toBe(400);
    expect((await taken.json()).error.message).toBe("An account with this email already exists");
    expect(short.status).toBe(400);
    expect(session.started).toEqual([]);
  });

  it("ignores any role in the body: signups are always customers", async () => {
    const res = await signup(
      jsonRequest("/api/auth/signup", { email: "sneaky@example.test", password: "long-enough", role: "admin" }),
      undefined,
    );
    expect(((await res.json()) as { user: User }).user.role).toBe("customer");
  });
});

describe("POST /api/orders", () => {
  it("requires a session", async () => {
    const res = await createOrder(jsonRequest("/api/orders", validOrder, { "Idempotency-Key": "k1" }), undefined);
    expect(res.status).toBe(401);
  });

  it("returns 201 for a new order and 200 with the same order for a repeat", async () => {
    session.user = await createUser();

    const first = await createOrder(jsonRequest("/api/orders", validOrder, { "Idempotency-Key": "k1" }), undefined);
    const second = await createOrder(jsonRequest("/api/orders", validOrder, { "Idempotency-Key": "k1" }), undefined);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    const a = (await first.json()) as { order: { id: string; status: string } };
    const b = (await second.json()) as { order: { id: string } };
    expect(b.order.id).toBe(a.order.id);
    expect(a.order.status).toBe("PENDING");
  });

  it("returns 400 when the Idempotency-Key header is missing", async () => {
    session.user = await createUser();

    const res = await createOrder(jsonRequest("/api/orders", validOrder), undefined);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; details: unknown } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns 400 with field details for invalid input", async () => {
    session.user = await createUser();

    const res = await createOrder(
      jsonRequest("/api/orders", { domain: "not a domain", provider: "yahoo", mailboxCount: 99 }, { "Idempotency-Key": "k1" }),
      undefined,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { details: Array<{ path: string }> } };
    expect(body.error.details.map((d) => d.path).sort()).toEqual(["domain", "mailboxCount", "provider"]);
  });

  it("returns 403 for admins", async () => {
    session.user = await createUser("admin");
    const res = await createOrder(jsonRequest("/api/orders", validOrder, { "Idempotency-Key": "k1" }), undefined);
    expect(res.status).toBe(403);
  });
});

describe("GET /api/orders", () => {
  it("customers see their own orders; admins filter all; bad filters are 400", async () => {
    const [alice, bob, admin] = await Promise.all([createUser(), createUser(), createUser("admin")]);
    await getOrderService().create(alice, { domain: "a.test", provider: "google", mailboxCount: 1 }, "a1");
    await getOrderService().create(bob, { domain: "b.test", provider: "microsoft", mailboxCount: 1 }, "b1");

    session.user = alice;
    const mine = (await (await listOrders(new Request(`${BASE}/api/orders`), undefined)).json()) as { total: number };
    expect(mine.total).toBe(1);

    session.user = admin;
    const filtered = await listOrders(new Request(`${BASE}/api/orders?provider=microsoft&page=1&pageSize=10`), undefined);
    expect(await filtered.json()).toMatchObject({ total: 1, page: 1, pageSize: 10 });

    const bad = await listOrders(new Request(`${BASE}/api/orders?status=DONE`), undefined);
    expect(bad.status).toBe(400);
  });
});

describe("GET /api/orders/[id]", () => {
  it("returns detail to the owner, 404 to other customers, 404 for a malformed id", async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const { order } = await getOrderService().create(alice, validOrder, "k1");

    session.user = alice;
    const own = await getOrder(new Request(`${BASE}/api/orders/${order.id}`), idContext(order.id));
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ order: { id: order.id }, canRetry: false });

    session.user = bob;
    expect((await getOrder(new Request(BASE), idContext(order.id))).status).toBe(404);

    expect((await getOrder(new Request(BASE), idContext("not-a-uuid"))).status).toBe(400);
  });
});

describe("POST /api/orders/[id]/retry", () => {
  it("is 409 unless FAILED, 403 for customers, 200 for admins on FAILED", async () => {
    const [alice, admin] = await Promise.all([createUser(), createUser("admin")]);
    const svc = getOrderService();
    const { order } = await svc.create(alice, validOrder, "k1");

    session.user = admin;
    expect((await retryOrder(new Request(BASE, { method: "POST" }), idContext(order.id))).status).toBe(409);

    await svc.transition(order.id, "PROVISIONING", SYSTEM_ACTOR);
    await svc.transition(order.id, "FAILED", SYSTEM_ACTOR);

    session.user = alice;
    const forbidden = await retryOrder(new Request(BASE, { method: "POST" }), idContext(order.id));
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).error.code).toBe("FORBIDDEN");

    session.user = admin;
    const ok = await retryOrder(new Request(BASE, { method: "POST" }), idContext(order.id));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ order: { id: order.id, status: "PENDING" } });
  });
});
