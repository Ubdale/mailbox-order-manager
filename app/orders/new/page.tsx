import { redirect } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";
import { CreateOrderForm } from "./CreateOrderForm";

export default async function NewOrderPage() {
  const user = await requirePageUser();
  if (user.role !== "customer") redirect("/admin/orders");

  return (
    <div className="panel narrow">
      <h1>New mailbox order</h1>
      <CreateOrderForm />
    </div>
  );
}
