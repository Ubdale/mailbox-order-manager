import Link from "next/link";
import type { Order } from "@/src/domain/types";
import { formatDate, shortId } from "./format";
import { RetryButton } from "./RetryButton";
import { StatusBadge } from "./StatusBadge";

interface Props {
  orders: readonly Order[];
  /** Admin view: show a retry button on FAILED orders. */
  showRetry?: boolean;
}

export function OrdersTable({ orders, showRetry = false }: Props) {
  if (orders.length === 0) {
    return <p className="muted">No orders found.</p>;
  }
  return (
    <table>
      <thead>
        <tr>
          <th>Order</th>
          <th>Domain</th>
          <th>Provider</th>
          <th>Mailboxes</th>
          <th>Status</th>
          <th>Created</th>
          {showRetry && <th />}
        </tr>
      </thead>
      <tbody>
        {orders.map((order) => (
          <tr key={order.id}>
            <td className="mono">
              <Link href={`/orders/${order.id}`}>{shortId(order.id)}</Link>
            </td>
            <td>{order.domain}</td>
            <td>{order.provider}</td>
            <td>{order.mailboxCount}</td>
            <td>
              <StatusBadge status={order.status} />
            </td>
            <td className="muted">{formatDate(order.createdAt)}</td>
            {showRetry && <td>{order.status === "FAILED" && <RetryButton orderId={order.id} />}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
