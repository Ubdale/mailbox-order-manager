import { redirect } from "next/navigation";
import type { User } from "@/src/domain/types";
import { getCurrentUser } from "./session";

/** For server-rendered pages: the logged-in user, or a redirect to /login. */
export async function requirePageUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
