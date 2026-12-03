import { requirePageUser } from "@/src/auth/pageGuards";
import { ORDER_STATUSES, PROVIDERS } from "@/src/domain/types";
import { getOrderService } from "@/src/services/OrderService";
import { listOrdersQuerySchema, type ListOrdersQuery } from "@/src/validation/orderSchemas";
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
  if (user.role !== "admin") {
    return (
      <div className="panel">
        <h1>403 – Forbidden</h1>
        <p>This page is for admins only.</p>
      </div>
    );
  }

  const raw = await searchParams;
  // Empty <select> values mean "any".
  const parsed = listOrdersQuerySchema.safeParse({
    status: raw.status || undefined,
    provider: raw.provider || undefined,
    page: raw.page,
  });
  const query = parsed.success ? parsed.data : listOrdersQuerySchema.parse({});
  const result = await getOrderService().list(user, query);

  return (
    <>
      <h1>All orders</h1>
      {!parsed.success && <p className="alert">Invalid filter in the URL; showing all orders.</p>}
      <form className="inline" method="get">
        <label>
          Status
          <select name="status" defaultValue={query.status ?? ""}>
            <option value="">Any</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Provider
          <select name="provider" defaultValue={query.provider ?? ""}>
            <option value="">Any</option>
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Filter</button>
      </form>
      <OrdersTable orders={result.items} showRetry />
      <Pagination {...result} hrefFor={(page) => hrefFor(query, page)} />
    </>
  );
}
