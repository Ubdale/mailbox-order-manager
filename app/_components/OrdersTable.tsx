import Link from "next/link";
import type { Order } from "@/src/domain/types";
import { formatDate, shortId } from "./format";
import { ProviderLabel } from "./ProviderLabel";
import { RetryButton } from "./RetryButton";
import { StatusBadge } from "./StatusBadge";

interface Props {
  /** canRetry comes from the service (admin list); when absent no retry button is shown. */
  orders: readonly (Order & { readonly canRetry?: boolean })[];
  /** Admin view: adds the retry column. */
  showRetry?: boolean;
}

export function OrdersTable({ orders, showRetry = false }: Props) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Domain</th>
            <th>Provider</th>
            <th className="num">Mailboxes</th>
            <th>Status</th>
            <th>Created</th>
            {showRetry && <th />}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id}>
              <td>
                <Link href={`/orders/${order.id}`} className="mono row-link">
                  #{shortId(order.id)}
                </Link>
              </td>
              <td>{order.domain}</td>
              <td>
                <ProviderLabel provider={order.provider} />
              </td>
              <td className="num">{order.mailboxCount}</td>
              <td>
                <StatusBadge status={order.status} />
              </td>
              <td className="muted small">{formatDate(order.createdAt)}</td>
              {showRetry && (
                <td className="num">{order.canRetry && <RetryButton orderId={order.id} size="small" />}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
