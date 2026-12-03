import { PrismaPg } from "@prisma/adapter-pg";
import { afterEach, describe, expect, it } from "vitest";
import { getPrisma } from "@/src/db/prisma";
import { SYSTEM_ACTOR, type Provider, type User } from "@/src/domain/types";
import { PrismaClient } from "@/src/generated/prisma/client";
import type { MailboxProvider, ProvisionResult } from "@/src/providers/MailboxProvider";
import type { MailboxProviderFactory } from "@/src/providers/providerFactory";
import { auditLogRepository } from "@/src/repositories/auditLogRepository";
import { mailboxRepository } from "@/src/repositories/mailboxRepository";
import { OrderService } from "@/src/services/OrderService";
import {
  ProvisioningService,
  WORKER_INTERRUPTED_ERROR,
  type Logger,
} from "@/src/services/ProvisioningService";
import { createUser } from "./factories";

const silent: Logger = { info: () => {}, error: () => {} };

/** Records every call; fails for addresses in `failFor`, throws for `throwFor`. */
class FakeProvider implements MailboxProvider {
  readonly calls: string[] = [];
  inFlight = 0;
  maxInFlight = 0;

  constructor(
    readonly name: Provider,
    private readonly behaviour: {
      failFor?: (address: string) => boolean;
      throwFor?: (address: string) => boolean;
      delayMs?: number;
    } = {},
  ) {}

  async provisionMailbox(address: string): Promise<ProvisionResult> {
    this.calls.push(address);
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      await new Promise((resolve) => setTimeout(resolve, this.behaviour.delayMs ?? 1));
      if (this.behaviour.throwFor?.(address)) throw new Error(`network down for ${address}`);
      if (this.behaviour.failFor?.(address)) return { ok: false, error: `cannot create ${address}` };
      return { ok: true };
    } finally {
      this.inFlight--;
    }
  }
}

function factoryFor(provider: FakeProvider): MailboxProviderFactory {
  return () => provider;
}

function worker(
  provider: FakeProvider,
  prisma: PrismaClient = getPrisma(),
  options = { mailboxConcurrency: 5, staleAfterMs: 60_000 },
): ProvisioningService {
  return new ProvisioningService(prisma, new OrderService(prisma), factoryFor(provider), options, silent);
}

async function createOrder(
  user: User,
  key: string,
  mailboxCount = 3,
  domain = "acme.test",
): Promise<string> {
  const { order } = await new OrderService(getPrisma()).create(
    user,
    { domain, provider: "google", mailboxCount },
    key,
  );
  return order.id;
}

async function statuses(orderId: string): Promise<{ order: string; mailboxes: string[] }> {
  const db = getPrisma();
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  const mailboxes = await mailboxRepository.listByOrder(db, orderId);
  return { order: order.status, mailboxes: mailboxes.map((m) => m.status) };
}

const extraClients: PrismaClient[] = [];
afterEach(async () => {
  await Promise.all(extraClients.splice(0).map((c) => c.$disconnect()));
});

describe("ProvisioningService", () => {
  it("provisions all mailboxes and moves the order PENDING -> PROVISIONING -> ACTIVE", async () => {
    const customer = await createUser();
    const orderId = await createOrder(customer, "k1");
    const provider = new FakeProvider("google");

    expect(await worker(provider).drain()).toBe(1);

    expect(await statuses(orderId)).toEqual({ order: "ACTIVE", mailboxes: ["ACTIVE", "ACTIVE", "ACTIVE"] });
    const log = await auditLogRepository.listByOrder(getPrisma(), orderId);
    expect(log.map((e) => [e.actorType, e.fromStatus, e.toStatus])).toEqual([
      ["user", null, "PENDING"],
      ["system", "PENDING", "PROVISIONING"],
      ["system", "PROVISIONING", "ACTIVE"],
    ]);
  });

  it("fails the order if any mailbox fails, keeping per-mailbox results", async () => {
    const customer = await createUser();
    const orderId = await createOrder(customer, "k1");
    const provider = new FakeProvider("google", { failFor: (a) => a.startsWith("mailbox2@") });

    await worker(provider).drain();

    expect(await statuses(orderId)).toEqual({ order: "FAILED", mailboxes: ["ACTIVE", "FAILED", "ACTIVE"] });
    const mailboxes = await mailboxRepository.listByOrder(getPrisma(), orderId);
    expect(mailboxes[1]?.lastError).toBe("cannot create mailbox2@acme.test");
  });

  it("treats a provider that throws as a failed mailbox", async () => {
    const customer = await createUser();
    const orderId = await createOrder(customer, "k1", 2);
    const provider = new FakeProvider("google", { throwFor: (a) => a.startsWith("mailbox1@") });

    await worker(provider).drain();

    const mailboxes = await mailboxRepository.listByOrder(getPrisma(), orderId);
    expect(mailboxes.map((m) => [m.status, m.lastError])).toEqual([
      ["FAILED", "network down for mailbox1@acme.test"],
      ["ACTIVE", null],
    ]);
    expect((await statuses(orderId)).order).toBe("FAILED");
  });

  it("after an admin retry, re-provisions only the failed mailboxes", async () => {
    const [customer, admin] = await Promise.all([createUser(), createUser("admin")]);
    const orderId = await createOrder(customer, "k1");
    await worker(new FakeProvider("google", { failFor: (a) => a.startsWith("mailbox2@") })).drain();

    await new OrderService(getPrisma()).retry(admin, orderId);
    const second = new FakeProvider("google");
    await worker(second).drain();

    expect(second.calls).toEqual(["mailbox2@acme.test"]);
    expect(await statuses(orderId)).toEqual({ order: "ACTIVE", mailboxes: ["ACTIVE", "ACTIVE", "ACTIVE"] });
  });

  it("runs at most mailboxConcurrency provider calls at once per order", async () => {
    const customer = await createUser();
    await createOrder(customer, "k1", 12);
    const provider = new FakeProvider("google", { delayMs: 20 });

    await worker(provider).drain();

    expect(provider.calls).toHaveLength(12);
    expect(provider.maxInFlight).toBe(5);
  });

  it("two workers running at once never process the same order", async () => {
    const customer = await createUser();
    const orderIds: string[] = [];
    // Distinct domains make every mailbox address unique across orders.
    for (let i = 0; i < 10; i++) orderIds.push(await createOrder(customer, `k${i}`, 2, `o${i}.test`));

    // Separate clients = separate connection pools, like two worker processes.
    const url = process.env.DATABASE_URL;
    const clients = [1, 2].map(() => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }));
    extraClients.push(...clients);
    const providers = [new FakeProvider("google", { delayMs: 10 }), new FakeProvider("google", { delayMs: 10 })];

    const processed = await Promise.all(
      clients.map((client, i) => worker(providers[i]!, client).drain()),
    );

    expect(processed[0]! + processed[1]!).toBe(10);
    const allCalls = providers.flatMap((p) => p.calls);
    expect(allCalls).toHaveLength(20); // 10 orders x 2 mailboxes
    expect(new Set(allCalls).size).toBe(20); // ...each provisioned exactly once

    const db = getPrisma();
    for (const id of orderIds) {
      const claims = await db.auditLog.count({
        where: { orderId: id, fromStatus: "PENDING", toStatus: "PROVISIONING" },
      });
      expect(claims).toBe(1);
      expect((await statuses(id)).order).toBe("ACTIVE");
    }
  });

  it("claimNext returns null when nothing is PENDING", async () => {
    expect(await worker(new FakeProvider("google")).claimNext()).toBeNull();
  });
});

describe("ProvisioningService.recoverStaleOrders", () => {
  async function backdate(orderId: string, minutes: number): Promise<void> {
    await getPrisma().$executeRaw`
      UPDATE orders SET updated_at = (now() AT TIME ZONE 'UTC') - make_interval(mins => ${minutes}::int)
      WHERE id = ${orderId}::uuid`;
  }

  it("fails orders stuck in PROVISIONING and their unfinished mailboxes; fresh ones are untouched", async () => {
    const customer = await createUser();
    const db = getPrisma();
    const orders = new OrderService(db);
    const stuck = await createOrder(customer, "stuck");
    const fresh = await createOrder(customer, "fresh");
    for (const id of [stuck, fresh]) {
      await orders.transition(id, "PROVISIONING", SYSTEM_ACTOR);
      await mailboxRepository.setStatusWhere(db, id, ["PENDING"], "PROVISIONING");
    }
    const [first] = await mailboxRepository.listByOrder(db, stuck);
    await mailboxRepository.setStatus(db, first!.id, "ACTIVE");
    await backdate(stuck, 10);

    const recovered = await worker(new FakeProvider("google"), db, {
      mailboxConcurrency: 5,
      staleAfterMs: 5 * 60_000,
    }).recoverStaleOrders();

    expect(recovered).toBe(1);
    expect(await statuses(stuck)).toEqual({ order: "FAILED", mailboxes: ["ACTIVE", "FAILED", "FAILED"] });
    const stuckMailboxes = await mailboxRepository.listByOrder(db, stuck);
    expect(stuckMailboxes[1]?.lastError).toBe(WORKER_INTERRUPTED_ERROR);
    expect((await statuses(fresh)).order).toBe("PROVISIONING");
  });

  it("a late worker cannot overwrite mailboxes that recovery already failed", async () => {
    const customer = await createUser();
    const db = getPrisma();
    const orderId = await createOrder(customer, "k1", 1);
    const svc = worker(new FakeProvider("google"), db, { mailboxConcurrency: 5, staleAfterMs: 1000 });
    const claimed = await svc.claimNext();
    await backdate(orderId, 10);
    await svc.recoverStaleOrders();

    // The "crashed" worker wakes up and tries to finish.
    await expect(svc.provisionOrder(claimed!)).rejects.toThrow();

    expect(await statuses(orderId)).toEqual({ order: "FAILED", mailboxes: ["FAILED"] });
  });
});
