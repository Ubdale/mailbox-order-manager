import { redirect } from "next/navigation";
import { requirePageUser } from "@/src/auth/pageGuards";

/** Sends each role to its home page. */
export default async function Home() {
  const user = await requirePageUser();
  redirect(user.role === "admin" ? "/admin/orders" : "/orders");
}
