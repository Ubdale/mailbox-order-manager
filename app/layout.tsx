import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/src/auth/session";
import { LogoutButton } from "./_components/LogoutButton";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mailbox Order Manager",
  description: "Order and track mailbox provisioning",
};

/** Reads the session cookie, so it streams in after the static shell. */
async function UserNav() {
  const user = await getCurrentUser();
  if (!user) return <nav />;
  return (
    <>
      <nav>
        {user.role === "customer" && (
          <>
            <Link href="/orders">My orders</Link>
            <Link href="/orders/new">New order</Link>
          </>
        )}
        {user.role === "admin" && <Link href="/admin/orders">All orders</Link>}
      </nav>
      <span className="who">
        {user.email} ({user.role})
      </span>
      <LogoutButton />
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="header">
          <Link href="/" className="brand">
            Mailbox Order Manager
          </Link>
          <Suspense fallback={<nav />}>
            <UserNav />
          </Suspense>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
