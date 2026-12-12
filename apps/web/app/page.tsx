import Link from "next/link";

import { ProductGrid } from "@/components/products/product-card";
import { buttonVariants } from "@/components/ui/button";
import { serverGet } from "@/lib/server-api";
import type { Category, ProductPage } from "@/lib/types";

export default async function Home() {
  const [categories, latest] = await Promise.all([
    serverGet<Category[]>("/categories"),
    serverGet<ProductPage>("/products?page_size=6&sort=newest"),
  ]);

  return (
    <div className="space-y-12">
      <section aria-labelledby="hero-heading" className="rounded-2xl bg-muted p-8 md:p-12">
        <h1 id="hero-heading" className="text-3xl md:text-4xl font-bold tracking-tight max-w-2xl">
          Shop by voice, keyboard or screen reader.
        </h1>
        <p className="mt-4 max-w-2xl text-lg">
          VocaMart is built to be used without a mouse. Press <kbd className="rounded border px-1.5 font-mono">Alt + V</kbd>{" "}
          and say “show me running shoes”, or press <kbd className="rounded border px-1.5 font-mono">?</kbd> to see every
          keyboard shortcut.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/products" className={buttonVariants({ size: "lg" })}>
            Browse all products
          </Link>
          <Link href="/accessibility" className={buttonVariants({ size: "lg", variant: "outline" })}>
            Accessibility features
          </Link>
        </div>
      </section>

      <section aria-labelledby="categories-heading">
        <h2 id="categories-heading" className="text-2xl font-semibold mb-4">
          Shop by category
        </h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {(categories ?? []).map((c) => (
            <li key={c.id}>
              <Link
                href={`/products?category=${c.slug}`}
                className="block rounded-xl border p-6 hover:bg-muted"
              >
                <span className="text-lg font-semibold">{c.name}</span>
                {c.description && <span className="block text-muted-foreground">{c.description}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="latest-heading">
        <h2 id="latest-heading" className="text-2xl font-semibold mb-4">
          New arrivals
        </h2>
        <ProductGrid products={latest?.items ?? []} />
      </section>
    </div>
  );
}
