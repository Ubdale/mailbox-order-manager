import { getPrisma, type Db } from "@/src/db/prisma";
import { assertTransition, canTransition } from "@/src/domain/orderStateMachine";
import type {
  Actor,
  AuditLogEntry,
  Mailbox,
  Order,
  OrderStatus,
  Page,
  PageRequest,
  User,
} from "@/src/domain/types";
import { ForbiddenError, InvalidTransitionError, NotFoundError } from "@/src/errors";
import { Prisma, type PrismaClient } from "@/src/generated/prisma/client";
import { auditLogRepository } from "@/src/repositories/auditLogRepository";
import { mailboxRepository } from "@/src/repositories/mailboxRepository";
import { orderRepository, type OrderFilter } from "@/src/repositories/orderRepository";
import type { CreateOrderInput, ListOrdersQuery } from "@/src/validation/orderSchemas";

export interface CreateOrderResult {
  readonly order: Order;
  /** false when the Idempotency-Key was seen before and the existing order is returned. */
  readonly created: boolean;
}

/** An order in the admin list, with whether this user may retry it (decided by the state machine). */
export interface OrderListItem extends Order {
  readonly canRetry: boolean;
}

export interface MailboxSummary {
  readonly total: number;
  readonly active: number;
  readonly failed: number;
  readonly provisioning: number;
  readonly pending: number;
}

export interface OrderDetail {
  readonly order: Order;
  readonly mailboxes: readonly Mailbox[];
  readonly auditLog: readonly AuditLogEntry[];
  readonly summary: MailboxSummary;
  /** PENDING or PROVISIONING: the worker has not finished with it yet. */
  readonly inProgress: boolean;
  readonly canRetry: boolean;
}

function summarize(mailboxes: readonly Mailbox[]): MailboxSummary {
  const count = (status: Mailbox["status"]) => mailboxes.filter((m) => m.status === status).length;
  return {
    total: mailboxes.length,
    active: count("ACTIVE"),
    failed: count("FAILED"),
    provisioning: count("PROVISIONING"),
    pending: count("PENDING"),
  };
}

function toActor(user: User): Actor {
  return { kind: "user", userId: user.id, role: user.role };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

export class OrderService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Idempotent: the same (user, idempotencyKey) always yields the same order.
   * Order, mailboxes and the creation audit row are written in one transaction.
   */
  async create(
    user: User,
    input: CreateOrderInput,
    idempotencyKey: string,
  ): Promise<CreateOrderResult> {
    this.assertCanCreateOrders(user);
    const existing = await orderRepository.findByIdempotencyKey(this.prisma, user.id, idempotencyKey);
    if (existing) return { order: existing, created: false };

    try {
      const order = await this.prisma.$transaction(async (tx) => {
        const created = await orderRepository.createWithMailboxes(tx, {
          userId: user.id,
          idempotencyKey,
          ...input,
        });
        await auditLogRepository.create(tx, {
          orderId: created.id,
          actor: toActor(user),
          fromStatus: null,
          toStatus: created.status,
        });
        return created;
      });
      return { order, created: true };
    } catch (err) {
      // A concurrent request with the same key won the race: return its order.
      if (!isUniqueViolation(err)) throw err;
      const winner = await orderRepository.findByIdempotencyKey(this.prisma, user.id, idempotencyKey);
      if (!winner) throw err;
      return { order: winner, created: false };
    }
  }

  /** Only customers place orders. Pages call this to decide whether to show the create form. */
  assertCanCreateOrders(user: User): void {
    if (user.role !== "customer") {
      throw new ForbiddenError("Only customers can create orders");
    }
  }

  /** The admin view of every customer's orders, filterable by status and provider. */
  async listAllOrders(user: User, query: ListOrdersQuery): Promise<Page<OrderListItem>> {
    if (user.role !== "admin") {
      throw new ForbiddenError("Only admins can view all orders");
    }
    const page = await this.list(user, query);
    const actor = toActor(user);
    return {
      ...page,
      items: page.items.map((order) => ({ ...order, canRetry: canTransition(order.status, "PENDING", actor) })),
    };
  }

  /** Customers only see their own orders; others look like they don't exist. */
  async getDetail(user: User, orderId: string): Promise<OrderDetail> {
    const order = await this.findVisibleOrder(this.prisma, user, orderId);
    const [mailboxes, auditLog] = await Promise.all([
      mailboxRepository.listByOrder(this.prisma, orderId),
      auditLogRepository.listByOrder(this.prisma, orderId),
    ]);
    return {
      order,
      mailboxes,
      auditLog,
      summary: summarize(mailboxes),
      inProgress: order.status === "PENDING" || order.status === "PROVISIONING",
      canRetry: canTransition(order.status, "PENDING", toActor(user)),
    };
  }

  /** Customers get their own orders; admins get all, optionally filtered. */
  async list(user: User, query: ListOrdersQuery): Promise<Page<Order>> {
    const filter: OrderFilter = {
      status: query.status,
      provider: query.provider,
      ...(user.role === "customer" ? { userId: user.id } : {}),
    };
    const page: PageRequest = { page: query.page, pageSize: query.pageSize };
    return orderRepository.list(this.prisma, filter, page);
  }

  /**
   * The only way to change an order's status. Validates against the state
   * machine, then writes the new status and an audit row atomically.
   *
   * Pass `tx` to join a caller's transaction (e.g. the worker's claim);
   * otherwise a new transaction is opened.
   */
  async transition(orderId: string, to: OrderStatus, actor: Actor, tx?: Db): Promise<Order> {
    const run = async (db: Db): Promise<Order> => {
      const order = await orderRepository.findById(db, orderId);
      if (!order) throw new NotFoundError("Order not found", { orderId });

      assertTransition(order.status, to, actor);

      const updated = await orderRepository.updateStatusIfCurrent(db, orderId, order.status, to);
      if (!updated) {
        throw new InvalidTransitionError("Order status changed concurrently; please retry", {
          orderId,
          from: order.status,
          to,
        });
      }
      await auditLogRepository.create(db, { orderId, actor, fromStatus: order.status, toStatus: to });

      const result = await orderRepository.findById(db, orderId);
      if (!result) throw new NotFoundError("Order not found", { orderId });
      return result;
    };

    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /**
   * Admin retry: FAILED -> PENDING, and only FAILED mailboxes go back to
   * PENDING (ACTIVE ones are kept, so work is never duplicated).
   */
  async retry(user: User, orderId: string): Promise<Order> {
    return this.prisma.$transaction(async (tx) => {
      await this.findVisibleOrder(tx, user, orderId);
      const order = await this.transition(orderId, "PENDING", toActor(user), tx);
      await mailboxRepository.setStatusWhere(tx, orderId, ["FAILED"], "PENDING");
      return order;
    });
  }

  private async findVisibleOrder(db: Db, user: User, orderId: string): Promise<Order> {
    const order = await orderRepository.findById(db, orderId);
    if (!order || (user.role === "customer" && order.userId !== user.id)) {
      throw new NotFoundError("Order not found", { orderId });
    }
    return order;
  }
}

let instance: OrderService | undefined;

export function getOrderService(): OrderService {
  instance ??= new OrderService(getPrisma());
  return instance;
}
