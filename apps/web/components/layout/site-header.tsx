"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { useAnnouncer } from "@/components/providers/announcer";
import { useAuth } from "@/components/providers/auth";
import { useCart } from "@/components/providers/cart";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/products", label: "Everything" },
  { href: "/products?category=clothing", label: "Clothing" },
  { href: "/products?category=shoes", label: "Shoes" },
  { href: "/products?category=electronics", label: "Electronics" },
  { href: "/products?category=home-kitchen", label: "Home & Kitchen" },
  { href: "/products?category=beauty", label: "Beauty" },
  { href: "/products?category=bags-accessories", label: "Bags & Accessories" },
];

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("font-display inline-flex items-center gap-1.5 text-2xl font-extrabold tracking-tight", className)}>
      <span aria-hidden="true" className="grid size-9 place-items-center rounded-full border-2 border-ink bg-marigold">
        <span className="soundbars text-ink" style={{ height: "0.9em" }}>
          <span /><span /><span />
        </span>
      </span>
      VocaMart
    </span>
  );
}

const navLink =
  "inline-flex h-11 items-center rounded-full px-4 font-bold hover:bg-muted aria-[current=page]:bg-ink aria-[current=page]:text-paper";

export function SiteHeader() {
  const { user, logout } = useAuth();
  const { cart } = useCart();
  const { announce } = useAnnouncer();
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const count = cart?.item_count ?? 0;

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
  }

  async function onLogout() {
    await logout();
    announce("You have signed out.");
    router.push("/");
  }

  return (
    <header className="border-b-2 border-ink bg-paper">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4">
        <Link href="/" className="mr-2 rounded-full">
          <Logo />
          <span className="sr-only">, home</span>
        </Link>

        <form role="search" onSubmit={onSearch} className="order-last flex w-full gap-2 md:order-none md:w-auto md:flex-1">
          <label htmlFor="site-search" className="sr-only">Search products</label>
          <div className="relative flex-1">
            <input
              id="site-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search, or just say it"
              aria-keyshortcuts="/"
              className="h-12 w-full rounded-full border-2 border-ink bg-card pl-5 pr-28 text-base placeholder:text-muted-foreground"
            />
            <button
              type="submit"
              className="absolute right-1.5 top-1.5 h-9 rounded-full bg-ink px-5 font-bold text-paper hover:bg-violet"
            >
              Search
            </button>
          </div>
        </form>

        <nav aria-label="Account" className="ml-auto flex flex-wrap items-center gap-1">
          {user ? (
            <>
              <Link href="/orders" className={navLink} aria-current={pathname.startsWith("/orders") ? "page" : undefined}>
                Orders
              </Link>
              <Link href="/account" className={navLink} aria-current={pathname === "/account" ? "page" : undefined}>
                {user.full_name.split(" ")[0]}
              </Link>
              {user.role === "ADMIN" && (
                <Link href="/admin" className={navLink} aria-current={pathname === "/admin" ? "page" : undefined}>
                  Admin
                </Link>
              )}
              <button type="button" onClick={onLogout} className={navLink}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className={navLink} aria-current={pathname === "/login" ? "page" : undefined}>
                Sign in
              </Link>
              <Link href="/register" className={navLink} aria-current={pathname === "/register" ? "page" : undefined}>
                Join
              </Link>
            </>
          )}
          <Link
            href="/cart"
            aria-current={pathname === "/cart" ? "page" : undefined}
            aria-keyshortcuts="Alt+C"
            className="ml-1 inline-flex h-12 items-center gap-2 rounded-full border-2 border-ink bg-card pl-4 pr-2 font-bold shadow-[3px_3px_0_var(--ink)] hover:-translate-y-px"
          >
            <BagIcon />
            Cart
            <span aria-hidden="true" className="grid min-w-8 place-items-center rounded-full bg-marigold px-2 py-0.5 text-ink">
              {count}
            </span>
            <span className="sr-only">, {count} {count === 1 ? "item" : "items"}</span>
          </Link>
        </nav>
      </div>

      <nav aria-label="Categories" className="border-t-2 border-ink/10">
        <ul className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-2">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="inline-flex h-10 items-center whitespace-nowrap rounded-full border-2 border-ink/15 px-4 font-bold hover:border-ink"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

function BagIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" className="size-5">
      <path d="M5 8h14l-1.2 12.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8z" />
      <path d="M9 10V6a3 3 0 0 1 6 0v4" />
    </svg>
  );
}
