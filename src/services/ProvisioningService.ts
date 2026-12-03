import { z } from "zod";
import { getPrisma } from "@/src/db/prisma";
import { SYSTEM_ACTOR, type Mailbox, type Order } from "@/src/domain/types";
import type { PrismaClient } from "@/src/generated/prisma/client";
import { mapWithConcurrency } from "@/src/lib/concurrency";
import type { ProvisionResult } from "@/src/providers/MailboxProvider";
import { createProviderFactory, type MailboxProviderFactory } from "@/src/providers/providerFactory";
import { mailboxRepository } from "@/src/repositories/mailboxRepository";
import { orderRepository } from "@/src/repositories/orderRepository";
import { getOrderService, type OrderService } from "./OrderService";

export interface ProvisioningOptions {
  /** Max provider calls in flight for one order. */
  readonly mailboxConcurrency: number;
  /** PROVISIONING orders older than this are treated as abandoned by a crashed worker. */
  readonly staleAfterMs: number;
}

export interface Logger {
  info(message: string): void;
  error(message: string, err?: unknown): void;
}

export const WORKER_INTERRUPTED_ERROR = "Worker interrupted before this mailbox finished; retry to provision it";

const envSchema = z.object({
  WORKER_MAILBOX_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  WORKER_STALE_AFTER_MS: z.coerce.number().int().min(1000).default(5 * 60 * 1000),
});

export function provisioningOptionsFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ProvisioningOptions {
  const parsed = envSchema.parse(env);
  return {
    mailboxConcurrency: parsed.WORKER_MAILBOX_CONCURRENCY,
    staleAfterMs: parsed.WORKER_STALE_AFTER_MS,
  };
}

const consoleLogger: Logger = {
  info: (message) => console.log(`[worker ${new Date().toISOString()}] ${message}`),
  error: (message, err) => console.error(`[worker ${new Date().toISOString()}] ${message}`, err ?? ""),
};

/**
 * Background provisioning. All order status changes go through
 * OrderService.transition() with the system actor.
 */
export class ProvisioningService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly orders: OrderService,
    private readonly providerFor: MailboxProviderFactory,
    private readonly options: ProvisioningOptions,
    private readonly log: Logger = consoleLogger,
  ) {}

  /**
   * Atomically claims the oldest PENDING order (FOR UPDATE SKIP LOCKED) and
   * moves it, and its PENDING mailboxes, to PROVISIONING. Returns null if none.
   */
  async claimNext(): Promise<Order | null> {
    return this.prisma.$transaction(async (tx) => {
      const [orderId] = await orderRepository.lockPendingIds(tx, 1);
      if (!orderId) return null;
      const order = await this.orders.transition(orderId, "PROVISIONING", SYSTEM_ACTOR, tx);
      await mailboxRepository.setStatusWhere(tx, orderId, ["PENDING"], "PROVISIONING");
      return order;
    });
  }

  /**
   * Provisions the order's PROVISIONING mailboxes (ACTIVE ones from an earlier
   * attempt are left alone), then sets the order ACTIVE if every mailbox is
   * ACTIVE, otherwise FAILED.
   */
  async provisionOrder(order: Order): Promise<Order> {
    const provider = this.providerFor(order.provider);
    const todo = (await mailboxRepository.listByOrder(this.prisma, order.id)).filter(
      (m) => m.status === "PROVISIONING",
    );

    await mapWithConcurrency(todo, this.options.mailboxConcurrency, async (mailbox: Mailbox) => {
      const result = await this.callProvider(() => provider.provisionMailbox(mailbox.address));
      await mailboxRepository.setStatusIfCurrent(
        this.prisma,
        mailbox.id,
        "PROVISIONING",
        result.ok ? "ACTIVE" : "FAILED",
        result.ok ? null : result.error,
      );
    });

    const mailboxes = await mailboxRepository.listByOrder(this.prisma, order.id);
    const allActive = mailboxes.every((m) => m.status === "ACTIVE");
    const final = await this.orders.transition(order.id, allActive ? "ACTIVE" : "FAILED", SYSTEM_ACTOR);
    const failed = mailboxes.filter((m) => m.status !== "ACTIVE").length;
    this.log.info(
      `Order ${order.id} -> ${final.status} (${mailboxes.length - failed}/${mailboxes.length} mailboxes active)`,
    );
    return final;
  }

  /** Claims and provisions orders one at a time until none are PENDING. Returns how many were processed. */
  async drain(shouldStop: () => boolean = () => false): Promise<number> {
    let processed = 0;
    while (!shouldStop()) {
      const order = await this.claimNext();
      if (!order) break;
      this.log.info(`Claimed order ${order.id} (${order.provider}, ${order.mailboxCount} mailboxes)`);
      try {
        await this.provisionOrder(order);
      } catch (err) {
        // E.g. stale recovery already failed this order. Log and continue with the next one.
        this.log.error(`Provisioning order ${order.id} did not complete`, err);
      }
      processed++;
    }
    return processed;
  }

  /**
   * Fails orders left in PROVISIONING by a crashed worker, so an admin can
   * retry them. Their unfinished mailboxes are marked FAILED.
   */
  async recoverStaleOrders(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const ids = await orderRepository.lockStaleProvisioningIds(tx, this.options.staleAfterMs);
      for (const id of ids) {
        await mailboxRepository.setStatusWhere(tx, id, ["PROVISIONING"], "FAILED", WORKER_INTERRUPTED_ERROR);
        await this.orders.transition(id, "FAILED", SYSTEM_ACTOR, tx);
        this.log.info(`Recovered stale order ${id} -> FAILED`);
      }
      return ids.length;
    });
  }

  /** A provider that throws counts as a failed mailbox. */
  private async callProvider(call: () => Promise<ProvisionResult>): Promise<ProvisionResult> {
    try {
      return await call();
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Provider call failed" };
    }
  }
}

export function createProvisioningService(log?: Logger): ProvisioningService {
  return new ProvisioningService(
    getPrisma(),
    getOrderService(),
    createProviderFactory(),
    provisioningOptionsFromEnv(),
    log,
  );
}
