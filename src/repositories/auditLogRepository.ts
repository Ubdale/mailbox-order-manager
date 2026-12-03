import type { Db } from "@/src/db/prisma";
import type { Actor, AuditLogEntry, OrderStatus } from "@/src/domain/types";

export interface NewAuditLog {
  readonly orderId: string;
  readonly actor: Actor;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus;
}

export const auditLogRepository = {
  async create(db: Db, { orderId, actor, fromStatus, toStatus }: NewAuditLog): Promise<void> {
    await db.auditLog.create({
      data: {
        orderId,
        actorType: actor.kind,
        actorUserId: actor.kind === "user" ? actor.userId : null,
        fromStatus,
        toStatus,
      },
    });
  },

  /** Oldest first, with the acting user's email for display. */
  async listByOrder(db: Db, orderId: string): Promise<AuditLogEntry[]> {
    const rows = await db.auditLog.findMany({
      where: { orderId },
      orderBy: { id: "asc" },
      include: { actorUser: { select: { email: true } } },
    });
    return rows.map((row) => ({
      id: row.id.toString(),
      orderId: row.orderId,
      actorType: row.actorType,
      actorUserId: row.actorUserId,
      actorEmail: row.actorUser?.email ?? null,
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      createdAt: row.createdAt,
    }));
  },
};
