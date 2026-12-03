import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/auth/session";
import { SignupForm } from "./SignupForm";

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="panel narrow">
      <h1>Create an account</h1>
      <SignupForm />
      <p className="muted">
        Already have an account? <Link href="/login">Log in</Link>
      </p>
    </div>
  );
}
