import type { Db } from "@/src/db/prisma";
import type { Mailbox, MailboxStatus } from "@/src/domain/types";
import type { Prisma } from "@/src/generated/prisma/client";

const mailboxSelect = {
  id: true,
  orderId: true,
  address: true,
  status: true,
  lastError: true,
  updatedAt: true,
} as const satisfies Prisma.MailboxSelect;

export const mailboxRepository = {
  async listByOrder(db: Db, orderId: string): Promise<Mailbox[]> {
    return db.mailbox.findMany({
      where: { orderId },
      select: mailboxSelect,
      orderBy: { position: "asc" },
    });
  },

  async setStatus(
    db: Db,
    id: string,
    status: MailboxStatus,
    lastError: string | null = null,
  ): Promise<void> {
    await db.mailbox.update({ where: { id }, data: { status, lastError } });
  },

  /** Moves every mailbox of the order that is in one of `from` to `to`. Returns how many changed. */
  async setStatusWhere(
    db: Db,
    orderId: string,
    from: readonly MailboxStatus[],
    to: MailboxStatus,
  ): Promise<number> {
    const { count } = await db.mailbox.updateMany({
      where: { orderId, status: { in: [...from] } },
      data: { status: to, ...(to === "PENDING" ? { lastError: null } : {}) },
    });
    return count;
  },
};
