import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/auth/session";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="panel narrow">
      <h1>Log in</h1>
      <LoginForm />
      <p className="muted">
        New here? <Link href="/signup">Create an account</Link>
      </p>
    </div>
  );
}
