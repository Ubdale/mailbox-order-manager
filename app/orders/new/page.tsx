import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";
import { CreateOrderForm } from "./CreateOrderForm";

export default async function NewOrderPage() {
  const user = await requirePageUser();
  if (user.role !== "customer") redirect("/admin/orders");

  return (
    <div style={{ maxWidth: 560 }}>
      <Link href="/orders" className="back-link">
        ← Back to my orders
      </Link>
      <div className="page-header">
        <div>
          <h1>New mailbox order</h1>
          <p className="muted">Choose a domain, a provider and how many mailboxes you need.</p>
        </div>
      </div>
      <div className="card card-body">
        <CreateOrderForm />
      </div>
    </div>
  );
}
