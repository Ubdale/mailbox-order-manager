"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface Item {
  href: string;
  label: string;
}

/** Header links with the current section highlighted. */
export function NavLinks({ items }: { items: readonly Item[] }) {
  const pathname = usePathname();
  // The longest matching prefix wins, so /orders/new doesn't also highlight /orders.
  const active = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav className="nav">
      {items.map((item) => (
        <Link key={item.href} href={item.href} className={`nav-link${item.href === active ? " active" : ""}`}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
