import { afterEach, describe, expect, it, vi } from "vitest";
import { getPrisma } from "@/src/db/prisma";
import { SYSTEM_ACTOR, type User } from "@/src/domain/types";
import { ForbiddenError, InvalidTransitionError, NotFoundError } from "@/src/errors";
import { auditLogRepository } from "@/src/repositories/auditLogRepository";
import { mailboxRepository } from "@/src/repositories/mailboxRepository";
import { OrderService } from "@/src/services/OrderService";
import type { CreateOrderInput } from "@/src/validation/orderSchemas";
import { createUser } from "./factories";

const input: CreateOrderInput = { domain: "acme.test", provider: "google", mailboxCount: 3 };

function service(): OrderService {
  return new OrderService(getPrisma());
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** Drives an order to FAILED with mailbox1 ACTIVE and the rest FAILED. */
async function createFailedOrder(owner: User): Promise<string> {
  const svc = service();
  const db = getPrisma();
  const { order } = await svc.create(owner, input, "failed-order");
  await svc.transition(order.id, "PROVISIONING", SYSTEM_ACTOR);
  const [m1, m2, m3] = await mailboxRepository.listByOrder(db, order.id);
  await mailboxRepository.setStatus(db, m1!.id, "ACTIVE");
  await mailboxRepository.setStatus(db, m2!.id, "FAILED", "boom");
  await mailboxRepository.setStatus(db, m3!.id, "FAILED", "boom");
  await svc.transition(order.id, "FAILED", SYSTEM_ACTOR);
  return order.id;
}

describe("OrderService.create", () => {
  it("creates a PENDING order, its mailboxes and a creation audit row by the customer", async () => {
    const customer = await createUser();

    const { order, created } = await service().create(customer, input, "k1");
    const detail = await service().getDetail(customer, order.id);

    expect(created).toBe(true);
    expect(order).toMatchObject({ status: "PENDING", userId: customer.id, mailboxCount: 3 });
    expect(detail.mailboxes).toHaveLength(3);
    expect(detail.auditLog.map((e) => [e.actorType, e.actorEmail, e.fromStatus, e.toStatus])).toEqual([
      ["user", customer.email, null, "PENDING"],
    ]);
  });

  it("returns the existing order for a repeated Idempotency-Key", async () => {
    const customer = await createUser();

    const first = await service().create(customer, input, "k1");
    const second = await service().create(customer, { ...input, mailboxCount: 9 }, "k1");

    expect(second).toEqual({ order: first.order, created: false });
    expect(await getPrisma().order.count()).toBe(1);
  });

  it("only customers can create orders", async () => {
    const admin = await createUser("admin");

    await expect(service().create(admin, input, "k1")).rejects.toBeInstanceOf(ForbiddenError);
    expect(await getPrisma().order.count()).toBe(0);
  });

  it("creates exactly one order when 10 requests with the same key race", async () => {
    const customer = await createUser();

    const results = await Promise.all(
      Array.from({ length: 10 }, () => service().create(customer, input, "same-key")),
    );

    const ids = new Set(results.map((r) => r.order.id));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    const db = getPrisma();
    expect(await db.order.count()).toBe(1);
    expect(await db.mailbox.count()).toBe(3);
    expect(await db.auditLog.count()).toBe(1);
  });
});

describe("OrderService authorization", () => {
  it("hides other customers' orders as not found; admins see everything", async () => {
    const [alice, bob, admin] = await Promise.all([
      createUser(),
      createUser(),
      createUser("admin"),
    ]);
    const { order } = await service().create(alice, input, "k1");

    await expect(service().getDetail(bob, order.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service().getDetail(admin, order.id)).resolves.toMatchObject({ order: { id: order.id } });
  });

  it("lists only the customer's own orders; admin lists all with filters", async () => {
    const [alice, bob, admin] = await Promise.all([
      createUser(),
      createUser(),
      createUser("admin"),
    ]);
    await service().create(alice, input, "a1");
    await service().create(alice, { ...input, provider: "microsoft" }, "a2");
    await service().create(bob, input, "b1");
    const paging = { page: 1, pageSize: 20 };

    expect((await service().list(alice, paging)).total).toBe(2);
    expect((await service().list(bob, paging)).total).toBe(1);
    expect((await service().list(admin, paging)).total).toBe(3);
    expect((await service().list(admin, { ...paging, provider: "microsoft" })).total).toBe(1);
    // A customer's filters never widen the scope beyond their own orders.
    expect((await service().list(bob, { ...paging, provider: "microsoft" })).total).toBe(0);
  });

  it("listAllOrders is admin-only", async () => {
    const [alice, admin] = await Promise.all([createUser(), createUser("admin")]);
    await service().create(alice, input, "a1");
    const paging = { page: 1, pageSize: 20 };

    await expect(service().listAllOrders(alice, paging)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await service().listAllOrders(admin, paging)).total).toBe(1);
  });

  it("assertCanCreateOrders allows customers only", async () => {
    const [alice, admin] = await Promise.all([createUser(), createUser("admin")]);

    expect(() => service().assertCanCreateOrders(alice)).not.toThrow();
    expect(() => service().assertCanCreateOrders(admin)).toThrow(ForbiddenError);
  });
});

describe("OrderService.transition", () => {
  it("changes status and appends an audit row", async () => {
    const customer = await createUser();
    const { order } = await service().create(customer, input, "k1");

    const updated = await service().transition(order.id, "PROVISIONING", SYSTEM_ACTOR);

    expect(updated.status).toBe("PROVISIONING");
    const log = await auditLogRepository.listByOrder(getPrisma(), order.id);
    expect(log.at(-1)).toMatchObject({ actorType: "system", fromStatus: "PENDING", toStatus: "PROVISIONING" });
  });

  it("rejects invalid transitions without writing anything", async () => {
    const customer = await createUser();
    const { order } = await service().create(customer, input, "k1");

    await expect(service().transition(order.id, "ACTIVE", SYSTEM_ACTOR)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    expect(await getPrisma().auditLog.count()).toBe(1); // creation row only
  });

  it("rolls back the status change if the audit write fails", async () => {
    const customer = await createUser();
    const { order } = await service().create(customer, input, "k1");
    vi.spyOn(auditLogRepository, "create").mockRejectedValueOnce(new Error("audit down"));

    await expect(service().transition(order.id, "PROVISIONING", SYSTEM_ACTOR)).rejects.toThrow(
      "audit down",
    );

    const after = await getPrisma().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe("PENDING");
  });

  it("returns NotFound for an unknown order", async () => {
    await expect(
      service().transition("00000000-0000-4000-8000-000000000000", "PROVISIONING", SYSTEM_ACTOR),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("OrderService.retry", () => {
  it("admin retry moves FAILED -> PENDING and resets only FAILED mailboxes", async () => {
    const [customer, admin] = await Promise.all([createUser(), createUser("admin")]);
    const orderId = await createFailedOrder(customer);

    const order = await service().retry(admin, orderId);
    const detail = await service().getDetail(admin, orderId);

    expect(order.status).toBe("PENDING");
    expect(detail.mailboxes.map((m) => [m.address, m.status, m.lastError])).toEqual([
      ["mailbox1@acme.test", "ACTIVE", null],
      ["mailbox2@acme.test", "PENDING", null],
      ["mailbox3@acme.test", "PENDING", null],
    ]);
    expect(detail.auditLog.at(-1)).toMatchObject({
      actorType: "user",
      actorEmail: admin.email,
      fromStatus: "FAILED",
      toStatus: "PENDING",
    });
  });

  it("admin list marks only FAILED orders as retryable", async () => {
    const [customer, admin] = await Promise.all([createUser(), createUser("admin")]);
    const failedId = await createFailedOrder(customer);
    const { order: pending } = await service().create(customer, input, "pending-order");

    const { items } = await service().listAllOrders(admin, { page: 1, pageSize: 20 });

    expect(Object.fromEntries(items.map((o) => [o.id, o.canRetry]))).toEqual({
      [failedId]: true,
      [pending.id]: false,
    });
  });

  it("getDetail summarizes mailbox statuses and whether the order is still in progress", async () => {
    const customer = await createUser();
    const orderId = await createFailedOrder(customer);
    const { order: fresh } = await service().create(customer, input, "fresh");

    const failed = await service().getDetail(customer, orderId);
    const pending = await service().getDetail(customer, fresh.id);

    expect(failed.summary).toEqual({ total: 3, active: 1, failed: 2, provisioning: 0, pending: 0 });
    expect(failed.inProgress).toBe(false);
    expect(pending.summary).toEqual({ total: 3, active: 0, failed: 0, provisioning: 0, pending: 3 });
    expect(pending.inProgress).toBe(true);
  });

  it("canRetry is true only for admins on FAILED orders", async () => {
    const [customer, admin] = await Promise.all([createUser(), createUser("admin")]);
    const orderId = await createFailedOrder(customer);

    expect((await service().getDetail(admin, orderId)).canRetry).toBe(true);
    expect((await service().getDetail(customer, orderId)).canRetry).toBe(false);
  });

  it("forbids customers from retrying their own order and leaves it unchanged", async () => {
    const customer = await createUser();
    const orderId = await createFailedOrder(customer);

    await expect(service().retry(customer, orderId)).rejects.toBeInstanceOf(ForbiddenError);

    const detail = await service().getDetail(customer, orderId);
    expect(detail.order.status).toBe("FAILED");
    expect(detail.mailboxes.filter((m) => m.status === "FAILED")).toHaveLength(2);
  });

  it("hides other customers' orders from retry as not found", async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const orderId = await createFailedOrder(alice);

    await expect(service().retry(bob, orderId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects retrying an order that is not FAILED", async () => {
    const [customer, admin] = await Promise.all([createUser(), createUser("admin")]);
    const { order } = await service().create(customer, input, "k1");

    await expect(service().retry(admin, order.id)).rejects.toBeInstanceOf(InvalidTransitionError);
  });
});
