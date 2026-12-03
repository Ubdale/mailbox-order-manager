import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/src/auth/session";
import { LogoutButton } from "./_components/LogoutButton";
import { NavLinks } from "./_components/NavLinks";
import { MailIcon } from "./_components/icons";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mailbox Order Manager",
  description: "Order and track mailbox provisioning",
};

const CUSTOMER_NAV = [
  { href: "/orders", label: "My orders" },
  { href: "/orders/new", label: "New order" },
] as const;

const ADMIN_NAV = [{ href: "/admin/orders", label: "All orders" }] as const;

/** Reads the session cookie, so it streams in after the static shell. */
async function UserNav() {
  const user = await getCurrentUser();
  if (!user) return <nav className="nav" />;
  return (
    <>
      <NavLinks items={user.role === "admin" ? ADMIN_NAV : CUSTOMER_NAV} />
      <div className="user-menu">
        <span className="avatar" aria-hidden="true">
          {user.email.charAt(0).toUpperCase()}
        </span>
        <span className="user-meta">
          <span className="email">{user.email}</span>
          <span className="role-tag">{user.role}</span>
        </span>
        <LogoutButton />
      </div>
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="header">
          <div className="header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark">
                <MailIcon size={17} />
              </span>
              Mailbox Order Manager
            </Link>
            <Suspense fallback={<nav className="nav" />}>
              <UserNav />
            </Suspense>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
