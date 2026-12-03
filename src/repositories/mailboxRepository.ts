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

  /**
   * Compare-and-set: only updates if the mailbox is still in `from`.
   * Returns false if something else (e.g. stale-order recovery) changed it first.
   */
  async setStatusIfCurrent(
    db: Db,
    id: string,
    from: MailboxStatus,
    to: MailboxStatus,
    lastError: string | null = null,
  ): Promise<boolean> {
    const { count } = await db.mailbox.updateMany({
      where: { id, status: from },
      data: { status: to, lastError },
    });
    return count === 1;
  },

  /**
   * Moves every mailbox of the order that is in one of `from` to `to`, and sets
   * lastError (cleared when omitted). Returns how many changed.
   */
  async setStatusWhere(
    db: Db,
    orderId: string,
    from: readonly MailboxStatus[],
    to: MailboxStatus,
    lastError: string | null = null,
  ): Promise<number> {
    const { count } = await db.mailbox.updateMany({
      where: { orderId, status: { in: [...from] } },
      data: { status: to, lastError },
    });
    return count;
  },
};
