import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";
import { getOrderService } from "@/src/services/OrderService";
import { listOrdersQuerySchema } from "@/src/validation/orderSchemas";
import { EmptyState } from "../_components/EmptyState";
import { OrdersTable } from "../_components/OrdersTable";
import { Pagination } from "../_components/Pagination";
import { PlusIcon } from "../_components/icons";

export default async function MyOrdersPage({ searchParams }: PageProps<"/orders">) {
  const user = await requirePageUser();
  if (user.role === "admin") redirect("/admin/orders");

  const parsed = listOrdersQuerySchema.safeParse({ page: (await searchParams).page });
  const query = parsed.success ? parsed.data : listOrdersQuerySchema.parse({});
  const result = await getOrderService().list(user, query);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>My orders</h1>
          <p className="muted">Track the mailboxes you have ordered and their setup status.</p>
        </div>
        <Link href="/orders/new" className="button">
          <PlusIcon /> New order
        </Link>
      </div>
      <div className="card table-card">
        {result.total === 0 ? (
          <EmptyState title="No orders yet">
            <p className="muted">Order mailboxes for your domain and we will set them up for you.</p>
            <Link href="/orders/new" className="button">
              <PlusIcon /> Place your first order
            </Link>
          </EmptyState>
        ) : (
          <>
            <OrdersTable orders={result.items} />
            <Pagination {...result} hrefFor={(page) => `/orders?page=${page}`} />
          </>
        )}
      </div>
    </>
  );
}
