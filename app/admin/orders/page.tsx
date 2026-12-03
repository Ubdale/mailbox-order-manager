import Link from "next/link";
import { requirePageUser } from "@/src/auth/pageGuards";
import { ORDER_STATUSES, PROVIDERS } from "@/src/domain/types";
import { ForbiddenError } from "@/src/errors";
import { getOrderService } from "@/src/services/OrderService";
import { listOrdersQuerySchema, type ListOrdersQuery } from "@/src/validation/orderSchemas";
import { EmptyState } from "../../_components/EmptyState";
import { PROVIDER_LABELS } from "../../_components/format";
import { OrdersTable } from "../../_components/OrdersTable";
import { Pagination } from "../../_components/Pagination";

function hrefFor(query: ListOrdersQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.provider) params.set("provider", query.provider);
  params.set("page", String(page));
  return `/admin/orders?${params.toString()}`;
}

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const user = await requirePageUser();

  const raw = await searchParams;
  // Empty <select> values mean "any".
  const parsed = listOrdersQuerySchema.safeParse({
    status: raw.status || undefined,
    provider: raw.provider || undefined,
    page: raw.page,
  });
  const query = parsed.success ? parsed.data : listOrdersQuerySchema.parse({});

  let result;
  try {
    result = await getOrderService().listAllOrders(user, query);
  } catch (err) {
    if (!(err instanceof ForbiddenError)) throw err;
    return (
      <div className="card card-body forbidden">
        <h1>403 – Forbidden</h1>
        <p className="muted" style={{ marginTop: "0.5rem" }}>
          This page is for admins only.
        </p>
        <p style={{ marginTop: "1rem" }}>
          <Link href="/orders">Go to my orders</Link>
        </p>
      </div>
    );
  }

  const filtered = Boolean(query.status || query.provider);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>All orders</h1>
          <p className="muted">Every customer order. Filter by status or provider, and retry failed orders.</p>
        </div>
      </div>
      {!parsed.success && (
        <p className="alert" style={{ marginBottom: "1rem" }}>
          Invalid filter in the URL; showing all orders.
        </p>
      )}
      <div className="card table-card">
        <form className="filters" method="get">
          <label className="field">
            <span>Status</span>
            <select name="status" defaultValue={query.status ?? ""}>
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Provider</span>
            <select name="provider" defaultValue={query.provider ?? ""}>
              <option value="">All providers</option>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">Apply filters</button>
          {filtered && (
            <Link href="/admin/orders" className="button secondary">
              Clear
            </Link>
          )}
        </form>
        {result.total === 0 ? (
          <EmptyState title={filtered ? "No orders match these filters" : "No orders yet"}>
            <p className="muted">
              {filtered ? "Try a different status or provider." : "Orders appear here as soon as customers place them."}
            </p>
          </EmptyState>
        ) : (
          <>
            <OrdersTable orders={result.items} showRetry />
            <Pagination {...result} hrefFor={(page) => hrefFor(query, page)} />
          </>
        )}
      </div>
    </>
  );
}
