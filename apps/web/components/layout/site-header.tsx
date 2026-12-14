"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { useAnnouncer } from "@/components/providers/announcer";
import { useAuth } from "@/components/providers/auth";
import { useCart } from "@/components/providers/cart";
import { cn } from "@/lib/utils";
import { useAssistant } from "@/components/voice/assistant";
import { MicIcon } from "@/components/voice/voice-dock";

const NAV = [
  { href: "/products", label: "All" },
  { href: "/products?category=electronics", label: "Electronics" },
  { href: "/products?category=mobile-phones", label: "Mobiles" },
  { href: "/products?category=laptops", label: "Laptops" },
  { href: "/products?category=fashion", label: "Fashion" },
  { href: "/products?category=shoes", label: "Shoes" },
  { href: "/products?category=watches-jewellery", label: "Watches & Jewellery" },
  { href: "/products?category=bags", label: "Bags" },
  { href: "/products?category=beauty", label: "Beauty" },
  { href: "/products?category=home-kitchen", label: "Home & Kitchen" },
  { href: "/products?category=sports", label: "Sports" },
  { href: "/products?category=groceries", label: "Groceries" },
];

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("font-display inline-flex items-center gap-1.5 text-2xl font-extrabold tracking-tight", className)}>
      <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-marigold">
        <span className="soundbars text-ink" style={{ height: "0.9em" }}>
          <span /><span /><span />
        </span>
      </span>
      VocaMart
    </span>
  );
}

const navLink =
  "inline-flex h-11 items-center rounded-md px-3 font-semibold text-white hover:bg-white/10 aria-[current=page]:bg-white/15";

export function SiteHeader() {
  const { user, logout } = useAuth();
  const { cart } = useCart();
  const { announce } = useAnnouncer();
  const { start, status } = useAssistant();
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
    <header className="bg-navy text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
        <Link href="/" className="mr-2 rounded-md px-1 py-1 hover:outline hover:outline-1 hover:outline-white/60">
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
              className="h-12 w-full rounded-lg border-0 bg-white pl-4 pr-36 text-base text-ink placeholder:text-[#5f6672] focus-visible:ring-4 focus-visible:ring-marigold"
            />
            <button
              type="button"
              onClick={() => start()}
              disabled={status !== "off"}
              className="absolute right-[4.75rem] top-1 grid size-10 place-items-center rounded-md text-ink hover:bg-muted disabled:text-success"
            >
              <MicIcon className="size-5" />
              <span className="sr-only">{status === "off" ? "Search by voice" : "Voice is on"}</span>
            </button>
            <button
              type="submit"
              className="absolute right-0 top-0 h-12 rounded-r-lg bg-marigold px-4 font-bold text-ink hover:bg-[#f5a50f]"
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
            className="ml-1 inline-flex h-12 items-center gap-2 rounded-md px-3 font-bold text-white hover:bg-white/10"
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

      <nav aria-label="Departments" className="bg-navy-2">
        <ul className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-1.5">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="inline-flex h-9 items-center whitespace-nowrap rounded-md px-3 text-[0.95rem] font-semibold text-white hover:bg-white/10"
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
