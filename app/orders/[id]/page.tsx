import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";
import type { AuditLogEntry } from "@/src/domain/types";
import { NotFoundError } from "@/src/errors";
import { getOrderService, type OrderDetail } from "@/src/services/OrderService";
import { orderIdSchema } from "@/src/validation/orderSchemas";
import { AutoRefresh } from "../../_components/AutoRefresh";
import { formatDate } from "../../_components/format";
import { ProviderLabel } from "../../_components/ProviderLabel";
import { RetryButton } from "../../_components/RetryButton";
import { StatusBadge } from "../../_components/StatusBadge";

function actorLabel(entry: AuditLogEntry): string {
  if (entry.actorType === "system") return "Provisioning worker";
  return entry.actorEmail ?? "Deleted user";
}

function changeLabel(entry: AuditLogEntry): string {
  if (!entry.fromStatus) return "Order placed";
  if (entry.fromStatus === "FAILED" && entry.toStatus === "PENDING") return "Retry requested";
  switch (entry.toStatus) {
    case "PROVISIONING":
      return "Provisioning started";
    case "ACTIVE":
      return "All mailboxes ready";
    case "FAILED":
      return "Provisioning failed";
    default:
      return `Moved to ${entry.toStatus}`;
  }
}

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
  const counts = {
    active: mailboxes.filter((m) => m.status === "ACTIVE").length,
    failed: mailboxes.filter((m) => m.status === "FAILED").length,
    busy: mailboxes.filter((m) => m.status === "PROVISIONING").length,
  };
  const pct = (n: number) => `${(n / Math.max(1, mailboxes.length)) * 100}%`;
  const backHref = user.role === "admin" ? "/admin/orders" : "/orders";

  return (
    <>
      <Link href={backHref} className="back-link">
        ← Back to {user.role === "admin" ? "all orders" : "my orders"}
      </Link>

      <div className="card">
        <div className="card-body">
          <div className="order-hero">
            <div>
              <h1>
                {order.domain} <StatusBadge status={order.status} />
              </h1>
              <p className="order-id mono">Order {order.id}</p>
            </div>
            <div>{canRetry ? <RetryButton orderId={order.id} /> : inProgress && <AutoRefresh />}</div>
          </div>

          <div className="progress">
            <div className="progress-bar" role="img" aria-label={`${counts.active} of ${mailboxes.length} mailboxes active`}>
              <span className="ok" style={{ width: pct(counts.active) }} />
              <span className="bad" style={{ width: pct(counts.failed) }} />
              <span className="busy" style={{ width: pct(counts.busy) }} />
            </div>
            <div className="progress-legend">
              <span>
                {counts.active} of {mailboxes.length} mailboxes active
              </span>
              <span>
                {counts.failed > 0 && `${counts.failed} failed`}
                {counts.failed > 0 && counts.busy > 0 && " · "}
                {counts.busy > 0 && `${counts.busy} in progress`}
              </span>
            </div>
          </div>
        </div>

        <div className="stats">
          <div className="stat">
            <div className="stat-label">Provider</div>
            <div className="stat-value">
              <ProviderLabel provider={order.provider} />
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">Mailboxes</div>
            <div className="stat-value">{order.mailboxCount}</div>
          </div>
          <div className="stat">
            <div className="stat-label">Created</div>
            <div className="stat-value small">{formatDate(order.createdAt)}</div>
          </div>
          <div className="stat">
            <div className="stat-label">Last update</div>
            <div className="stat-value small">{formatDate(order.updatedAt)}</div>
          </div>
        </div>
      </div>

      <section className="section">
        <div className="section-title">
          <h2>Mailboxes</h2>
          <span className="muted small">{mailboxes.length}</span>
        </div>
        <div className="card table-card">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Address</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {mailboxes.map((m) => (
                  <tr key={m.id}>
                    <td className="mono">{m.address}</td>
                    <td>
                      <StatusBadge status={m.status} />
                    </td>
                    <td>{m.lastError ? <span className="error-text">{m.lastError}</span> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <h2>Activity</h2>
          <span className="muted small">audit log</span>
        </div>
        <div className="card">
          <ol className="timeline">
            {auditLog.map((entry) => (
              <li key={entry.id}>
                <span className={`dot ${entry.toStatus}`} />
                <div className="what">
                  <strong>{changeLabel(entry)}</strong>
                  {entry.fromStatus && <StatusBadge status={entry.fromStatus} />}
                  {entry.fromStatus && <span className="muted">→</span>}
                  <StatusBadge status={entry.toStatus} />
                </div>
                <div className="meta">
                  {actorLabel(entry)} · {formatDate(entry.createdAt)}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}
