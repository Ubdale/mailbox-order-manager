import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/auth/session";
import { MailIcon } from "../_components/icons";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <span className="brand-mark">
          <MailIcon size={22} />
        </span>
        <h1>Welcome back</h1>
        <p className="subtitle">Log in to order and track business mailboxes.</p>
        <LoginForm />
      </div>
    </div>
  );
}
