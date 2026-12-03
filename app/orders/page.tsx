import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";
import { getOrderService } from "@/src/services/OrderService";
import { listOrdersQuerySchema } from "@/src/validation/orderSchemas";
import { OrdersTable } from "../_components/OrdersTable";
import { Pagination } from "../_components/Pagination";

export default async function MyOrdersPage({ searchParams }: PageProps<"/orders">) {
  const user = await requirePageUser();
  if (user.role === "admin") redirect("/admin/orders");

  const parsed = listOrdersQuerySchema.safeParse({ page: (await searchParams).page });
  const query = parsed.success ? parsed.data : listOrdersQuerySchema.parse({});
  const result = await getOrderService().list(user, query);

  return (
    <>
      <div className="toolbar">
        <h1>My orders</h1>
        <Link href="/orders/new" className="button">
          New order
        </Link>
      </div>
      <OrdersTable orders={result.items} />
      <Pagination {...result} hrefFor={(page) => `/orders?page=${page}`} />
    </>
  );
}
