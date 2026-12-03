import type { Db } from "@/src/db/prisma";
import {
  mailboxAddresses,
  type Order,
  type OrderStatus,
  type Page,
  type PageRequest,
  type Provider,
} from "@/src/domain/types";
import type { Prisma } from "@/src/generated/prisma/client";

const orderSelect = {
  id: true,
  userId: true,
  domain: true,
  provider: true,
  mailboxCount: true,
  status: true,
  idempotencyKey: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.OrderSelect;

export interface NewOrder {
  readonly userId: string;
  readonly domain: string;
  readonly provider: Provider;
  readonly mailboxCount: number;
  readonly idempotencyKey: string;
}

export interface OrderFilter {
  readonly userId?: string;
  readonly status?: OrderStatus;
  readonly provider?: Provider;
}

export const orderRepository = {
  /**
   * Creates the order and its mailboxes. Throws Prisma error P2002 if
   * (userId, idempotencyKey) already exists; the service turns that into
   * "return the existing order".
   */
  async createWithMailboxes(db: Db, input: NewOrder): Promise<Order> {
    return db.order.create({
      data: {
        ...input,
        mailboxes: {
          create: mailboxAddresses(input.domain, input.mailboxCount).map((address, i) => ({
            position: i + 1,
            address,
          })),
        },
      },
      select: orderSelect,
    });
  },

  async findById(db: Db, id: string): Promise<Order | null> {
    return db.order.findUnique({ where: { id }, select: orderSelect });
  },

  async findByIdempotencyKey(db: Db, userId: string, idempotencyKey: string): Promise<Order | null> {
    return db.order.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      select: orderSelect,
    });
  },

  /** Newest first. */
  async list(db: Db, filter: OrderFilter, { page, pageSize }: PageRequest): Promise<Page<Order>> {
    const where: Prisma.OrderWhereInput = {
      userId: filter.userId,
      status: filter.status,
      provider: filter.provider,
    };
    const [items, total] = await Promise.all([
      db.order.findMany({
        where,
        select: orderSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      db.order.count({ where }),
    ]);
    return { items, total, page, pageSize };
  },

  /**
   * Compare-and-set: only updates if the order is still in `from`.
   * Returns false if another writer changed it first.
   * Only OrderService.transition() may call this.
   */
  async updateStatusIfCurrent(
    db: Db,
    id: string,
    from: OrderStatus,
    to: OrderStatus,
  ): Promise<boolean> {
    const { count } = await db.order.updateMany({ where: { id, status: from }, data: { status: to } });
    return count === 1;
  },
};
