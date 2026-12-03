import { notFound } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";
import { NotFoundError } from "@/src/errors";
import { getOrderService, type OrderDetail } from "@/src/services/OrderService";
import { orderIdSchema } from "@/src/validation/orderSchemas";
import { AutoRefresh } from "../../_components/AutoRefresh";
import { formatDate } from "../../_components/format";
import { RetryButton } from "../../_components/RetryButton";
import { StatusBadge } from "../../_components/StatusBadge";

export default async function OrderDetailPage({ params }: PageProps<"/orders/[id]">) {
  const user = await requirePageUser();
  const id = orderIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  let detail: OrderDetail;
  try {
    detail = await getOrderService().getDetail(user, id.data);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const { order, mailboxes, auditLog, canRetry } = detail;
  const inProgress = order.status === "PENDING" || order.status === "PROVISIONING";
  const active = mailboxes.filter((m) => m.status === "ACTIVE").length;

  return (
    <>
      <div className="toolbar">
        <h1>
          Order <span className="mono">{order.id}</span>
        </h1>
        {canRetry && <RetryButton orderId={order.id} />}
      </div>

      <div className="panel">
        <dl className="meta">
          <dt>Status</dt>
          <dd>
            <StatusBadge status={order.status} />
          </dd>
          <dt>Domain</dt>
          <dd>{order.domain}</dd>
          <dt>Provider</dt>
          <dd>{order.provider}</dd>
          <dt>Mailboxes</dt>
          <dd>
            {active} of {order.mailboxCount} active
          </dd>
          <dt>Created</dt>
          <dd>{formatDate(order.createdAt)}</dd>
          <dt>Last updated</dt>
          <dd>{formatDate(order.updatedAt)}</dd>
        </dl>
        {inProgress && <AutoRefresh />}
      </div>

      <h2>Mailboxes</h2>
      <table>
        <thead>
          <tr>
            <th>Address</th>
            <th>Status</th>
            <th>Error</th>
          </tr>
        </thead>
        <tbody>
          {mailboxes.map((m) => (
            <tr key={m.id}>
              <td className="mono">{m.address}</td>
              <td>
                <StatusBadge status={m.status} />
              </td>
              <td className="error-text">{m.lastError ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Audit log</h2>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Change</th>
            <th>By</th>
          </tr>
        </thead>
        <tbody>
          {auditLog.map((entry) => (
            <tr key={entry.id}>
              <td className="muted">{formatDate(entry.createdAt)}</td>
              <td>
                {entry.fromStatus ? (
                  <>
                    <StatusBadge status={entry.fromStatus} /> → <StatusBadge status={entry.toStatus} />
                  </>
                ) : (
                  <>
                    Created as <StatusBadge status={entry.toStatus} />
                  </>
                )}
              </td>
              <td>{entry.actorType === "system" ? "Worker" : (entry.actorEmail ?? "Deleted user")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
