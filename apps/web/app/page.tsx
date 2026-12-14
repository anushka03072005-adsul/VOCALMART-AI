import Link from "next/link";

import { productImage, ProductGrid } from "@/components/products/product-card";
import { discountPercent } from "@/components/products/price";
import { buttonVariants } from "@/components/ui/button";
import { SayChip } from "@/components/voice/say-chip";
import { serverGet } from "@/lib/server-api";
import type { Category, ProductListItem, ProductPage } from "@/lib/types";

export default async function Home() {
  // The whole catalog (two pages of 100), cached by serverGet, for the rows below.
  const [categories, first, second] = await Promise.all([
    serverGet<Category[]>("/categories"),
    serverGet<ProductPage>("/products?page_size=100&sort=newest&page=1"),
    serverGet<ProductPage>("/products?page_size=100&sort=newest&page=2"),
  ]);
  const products = [...(first?.items ?? []), ...(second?.items ?? [])];
  const departments = (categories ?? []).filter((c) => c.parent_id === null);

  // Four photos per department, from its subcategories.
  const byDepartment = new Map<string, ProductListItem[]>();
  for (const dept of departments) {
    const slugs = new Set([dept.slug, ...dept.children.map((c) => c.slug)]);
    byDepartment.set(dept.slug, products.filter((p) => slugs.has(p.category.slug)).slice(0, 4));
  }
  const deals = [...products]
    .filter((p) => p.in_stock && discountPercent(p.price, p.mrp) !== null)
    .sort((a, b) => (discountPercent(b.price, b.mrp) ?? 0) - (discountPercent(a.price, a.mrp) ?? 0))
    .slice(0, 8);
  const topRated = [...products]
    .filter((p) => p.in_stock && p.rating)
    .sort((a, b) => Number(b.rating) - Number(a.rating))
    .slice(0, 8);
  const heroShots = products.filter((p) => ["laptops", "mobile-phones", "mens-watches", "fragrances"].includes(p.category.slug));
  const pick = (slug: string) => heroShots.find((p) => p.category.slug === slug);

  return (
    <div className="space-y-10">
      <section
        aria-labelledby="hero-heading"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-navy via-navy-2 to-[#0a58b3] p-6 text-white sm:p-10"
      >
        <div className="grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-semibold">
              <span className="soundbars text-marigold" aria-hidden="true"><span /><span /><span /><span /></span>
              Voice-first shopping
            </p>
            <h1 id="hero-heading" className="mt-4 text-4xl font-bold sm:text-6xl">
              Shop everything. <span className="text-marigold">Just say it.</span>
            </h1>
            <p className="mt-4 max-w-xl text-lg text-white/85">
              Press any key, then talk. VocaMart finds products, reads them aloud, adds them to your cart and checks
              you out with cash on delivery. No mouse, no screen needed.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/products" className={buttonVariants({ size: "lg", variant: "secondary" })}>
                Shop all products
              </Link>
              <Link href="/accessibility" className="inline-flex h-13 items-center rounded-full border border-white/50 px-7 font-bold hover:bg-white/10">
                Everything you can say
              </Link>
            </div>
            <ul className="mt-6 flex flex-wrap gap-2" aria-label="Try saying">
              <li><SayChip phrase="Show me phones under 20000" /></li>
              <li><SayChip phrase="Find perfumes" /></li>
              <li><SayChip phrase="What's in my cart?" /></li>
            </ul>
          </div>
          <div aria-hidden="true" className="hidden grid-cols-2 gap-3 lg:grid">
            {["laptops", "mobile-phones", "mens-watches", "fragrances"].map((slug, i) => {
              const p = pick(slug);
              const img = p ? productImage(p) : null;
              return (
                <div key={slug} className={`grid aspect-square place-items-center rounded-xl bg-white p-4 shadow-lg ${i % 2 ? "translate-y-6" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {img && <img src={img} alt="" className="max-h-full max-w-full object-contain" />}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section aria-labelledby="dept-heading">
        <h2 id="dept-heading" className="sr-only">Shop by department</h2>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {departments.slice(0, 8).map((dept) => (
            <li key={dept.id} className="sticker flex flex-col p-4">
              <h3 className="text-xl font-bold">{dept.name}</h3>
              <ul className="mt-3 grid flex-1 grid-cols-2 gap-3" aria-label={`Popular in ${dept.name}`}>
                {(byDepartment.get(dept.slug) ?? []).map((p) => (
                  <li key={p.id}>
                    <Link href={`/products/${p.slug}`} className="group block">
                      <span className="grid aspect-square place-items-center rounded-lg bg-[#f7f8fa] p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={productImage(p) ?? ""} alt="" loading="lazy" className="max-h-full max-w-full object-contain mix-blend-multiply" />
                      </span>
                      <span className="mt-1 line-clamp-1 text-sm group-hover:underline">{p.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href={`/products?category=${dept.slug}`} className="mt-3 text-sm font-semibold text-[#0a58b3] hover:underline">
                See all in {dept.name}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {deals.length > 0 && (
        <section aria-labelledby="deals-heading" className="sticker p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="deals-heading" className="text-2xl font-bold">Today’s deals</h2>
            <Link href="/products" className="text-sm font-semibold text-[#0a58b3] hover:underline">See all deals</Link>
          </div>
          <div className="mt-4">
            <ProductGrid products={deals} />
          </div>
        </section>
      )}

      {topRated.length > 0 && (
        <section aria-labelledby="rated-heading" className="sticker p-5">
          <h2 id="rated-heading" className="text-2xl font-bold">Top rated by shoppers</h2>
          <div className="mt-4">
            <ProductGrid products={topRated} />
          </div>
        </section>
      )}

      <section aria-labelledby="how-heading" className="rounded-2xl bg-white p-6 shadow-sm">
        <h2 id="how-heading" className="text-2xl font-bold">Shopping by voice, in three steps</h2>
        <ol className="mt-4 grid gap-4 md:grid-cols-3">
          {[
            ["Press any key", "Or tap anywhere. That single press is the only one you need."],
            ["Say what you want", "“Show me shoes under 3000.” Results are read back as a numbered list."],
            ["Pick, add, done", "“Number two.” “Add it to my cart.” “Checkout.” Pay cash on delivery."],
          ].map(([title, body], i) => (
            <li key={title} className="flex gap-3">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-marigold font-bold">{i + 1}</span>
              <div>
                <h3 className="font-bold">{title}</h3>
                <p className="text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
