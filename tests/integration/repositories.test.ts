import { describe, expect, it } from "vitest";
import { getPrisma } from "@/src/db/prisma";
import { SYSTEM_ACTOR } from "@/src/domain/types";
import { auditLogRepository } from "@/src/repositories/auditLogRepository";
import { mailboxRepository } from "@/src/repositories/mailboxRepository";
import { orderRepository, type NewOrder } from "@/src/repositories/orderRepository";
import { Prisma } from "@/src/generated/prisma/client";
import { createUser } from "./factories";

function newOrder(userId: string, overrides: Partial<NewOrder> = {}): NewOrder {
  return {
    userId,
    domain: "acme.test",
    provider: "google",
    mailboxCount: 3,
    idempotencyKey: "key-1",
    ...overrides,
  };
}

describe("orderRepository", () => {
  it("creates an order with mailbox1..N addresses, all PENDING", async () => {
    const db = getPrisma();
    const user = await createUser();

    const order = await orderRepository.createWithMailboxes(db, newOrder(user.id));
    const mailboxes = await mailboxRepository.listByOrder(db, order.id);

    expect(order.status).toBe("PENDING");
    expect(mailboxes.map((m) => [m.address, m.status])).toEqual([
      ["mailbox1@acme.test", "PENDING"],
      ["mailbox2@acme.test", "PENDING"],
      ["mailbox3@acme.test", "PENDING"],
    ]);
  });

  it("rejects a duplicate (userId, idempotencyKey) with P2002 and leaves no extra rows", async () => {
    const db = getPrisma();
    const user = await createUser();
    await orderRepository.createWithMailboxes(db, newOrder(user.id));

    const duplicate = orderRepository.createWithMailboxes(db, newOrder(user.id));

    await expect(duplicate).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    await expect(duplicate).rejects.toMatchObject({ code: "P2002" });
    expect(await db.order.count()).toBe(1);
    expect(await db.mailbox.count()).toBe(3);
  });

  it("allows the same idempotency key for different users", async () => {
    const db = getPrisma();
    const [a, b] = await Promise.all([createUser(), createUser()]);

    await orderRepository.createWithMailboxes(db, newOrder(a.id));
    await orderRepository.createWithMailboxes(db, newOrder(b.id));

    expect(await db.order.count()).toBe(2);
  });

  it("finds an order by idempotency key", async () => {
    const db = getPrisma();
    const user = await createUser();
    const created = await orderRepository.createWithMailboxes(db, newOrder(user.id));

    expect(await orderRepository.findByIdempotencyKey(db, user.id, "key-1")).toEqual(created);
    expect(await orderRepository.findByIdempotencyKey(db, user.id, "other")).toBeNull();
  });

  it("lists with user/status/provider filters and pagination, newest first", async () => {
    const db = getPrisma();
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    for (let i = 1; i <= 5; i++) {
      await orderRepository.createWithMailboxes(
        db,
        newOrder(alice.id, {
          idempotencyKey: `a${i}`,
          provider: i % 2 === 0 ? "microsoft" : "google",
          mailboxCount: 1,
        }),
      );
    }
    await orderRepository.createWithMailboxes(db, newOrder(bob.id, { mailboxCount: 1 }));

    const page1 = await orderRepository.list(db, { userId: alice.id }, { page: 1, pageSize: 2 });
    expect(page1.total).toBe(5);
    expect(page1.items.map((o) => o.idempotencyKey)).toEqual(["a5", "a4"]);

    const page3 = await orderRepository.list(db, { userId: alice.id }, { page: 3, pageSize: 2 });
    expect(page3.items.map((o) => o.idempotencyKey)).toEqual(["a1"]);

    const microsoft = await orderRepository.list(db, { provider: "microsoft" }, { page: 1, pageSize: 10 });
    expect(microsoft.total).toBe(2);

    const failed = await orderRepository.list(db, { status: "FAILED" }, { page: 1, pageSize: 10 });
    expect(failed.total).toBe(0);
  });

  it("updateStatusIfCurrent only updates when the current status matches", async () => {
    const db = getPrisma();
    const user = await createUser();
    const order = await orderRepository.createWithMailboxes(db, newOrder(user.id));

    expect(await orderRepository.updateStatusIfCurrent(db, order.id, "PENDING", "PROVISIONING")).toBe(true);
    expect(await orderRepository.updateStatusIfCurrent(db, order.id, "PENDING", "PROVISIONING")).toBe(false);
    expect((await orderRepository.findById(db, order.id))?.status).toBe("PROVISIONING");
  });
});

describe("mailboxRepository", () => {
  it("sets status per mailbox and resets only the selected statuses", async () => {
    const db = getPrisma();
    const user = await createUser();
    const order = await orderRepository.createWithMailboxes(db, newOrder(user.id));
    const [m1, m2] = await mailboxRepository.listByOrder(db, order.id);

    await mailboxRepository.setStatus(db, m1!.id, "ACTIVE");
    await mailboxRepository.setStatus(db, m2!.id, "FAILED", "quota exceeded");

    const changed = await mailboxRepository.setStatusWhere(db, order.id, ["FAILED"], "PENDING");
    expect(changed).toBe(1);

    const after = await mailboxRepository.listByOrder(db, order.id);
    expect(after.map((m) => [m.status, m.lastError])).toEqual([
      ["ACTIVE", null],
      ["PENDING", null],
      ["PENDING", null],
    ]);
  });
});

describe("auditLogRepository", () => {
  it("records user and system actors, oldest first, with actor email", async () => {
    const db = getPrisma();
    const user = await createUser();
    const order = await orderRepository.createWithMailboxes(db, newOrder(user.id));

    await auditLogRepository.create(db, {
      orderId: order.id,
      actor: { kind: "user", userId: user.id, role: "customer" },
      fromStatus: null,
      toStatus: "PENDING",
    });
    await auditLogRepository.create(db, {
      orderId: order.id,
      actor: SYSTEM_ACTOR,
      fromStatus: "PENDING",
      toStatus: "PROVISIONING",
    });

    const entries = await auditLogRepository.listByOrder(db, order.id);
    expect(entries.map((e) => [e.actorType, e.actorEmail, e.fromStatus, e.toStatus])).toEqual([
      ["user", user.email, null, "PENDING"],
      ["system", null, "PENDING", "PROVISIONING"],
    ]);
  });
});
