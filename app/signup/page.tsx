import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/auth/session";
import { MailIcon } from "../_components/icons";
import { SignupForm } from "./SignupForm";

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <span className="brand-mark">
          <MailIcon size={22} />
        </span>
        <h1>Create your account</h1>
        <p className="subtitle">Order mailboxes for your domain in a few clicks.</p>
        <SignupForm />
        <p className="auth-footer">
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}
