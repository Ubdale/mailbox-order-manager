import type { MailboxStatus, OrderStatus } from "@/src/domain/types";

export function StatusBadge({ status }: { status: OrderStatus | MailboxStatus }) {
  return <span className={`badge badge-${status}`}>{status}</span>;
}
