"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { VoiceButton } from "@/components/voice/voice-button";
import { buttonVariants } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useAuth } from "@/components/providers/auth";
import { useCart } from "@/components/providers/cart";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/products", label: "Shop" },
  { href: "/products?category=clothing", label: "Clothing" },
  { href: "/products?category=shoes", label: "Shoes" },
  { href: "/products?category=electronics", label: "Electronics" },
];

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
    <header className="border-b bg-background">
      <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
        <Link href="/" className="text-xl font-bold tracking-tight mr-2">
          VocaMart<span className="sr-only">, home</span>
        </Link>

        <form role="search" onSubmit={onSearch} className="flex flex-1 min-w-56 gap-2">
          <label htmlFor="site-search" className="sr-only">
            Search products
          </label>
          <input
            id="site-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products"
            aria-keyshortcuts="/"
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-base"
          />
          <button type="submit" className={buttonVariants()}>
            Search
          </button>
        </form>

        <VoiceButton />

        <nav aria-label="Account" className="flex items-center gap-1">
          <Link
            href="/cart"
            className={buttonVariants({ variant: "outline" })}
            aria-current={pathname === "/cart" ? "page" : undefined}
            aria-keyshortcuts="Alt+C"
          >
            Cart
            <span aria-hidden="true" className="ml-1 rounded-full bg-primary px-2 text-xs text-primary-foreground">
              {count}
            </span>
            <span className="sr-only">, {count} {count === 1 ? "item" : "items"}</span>
          </Link>
          {user ? (
            <>
              <Link href="/orders" className={buttonVariants({ variant: "ghost" })}>
                Orders
              </Link>
              <Link href="/account" className={buttonVariants({ variant: "ghost" })}>
                Account
              </Link>
              {user.role === "ADMIN" && (
                <Link href="/admin" className={buttonVariants({ variant: "ghost" })}>
                  Admin
                </Link>
              )}
              <button type="button" onClick={onLogout} className={buttonVariants({ variant: "ghost" })}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className={buttonVariants({ variant: "ghost" })}>
                Sign in
              </Link>
              <Link href="/register" className={buttonVariants({ variant: "outline" })}>
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>
      <nav aria-label="Categories" className="border-t">
        <ul className="max-w-6xl mx-auto px-4 flex flex-wrap gap-1 py-1">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-sm")}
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
