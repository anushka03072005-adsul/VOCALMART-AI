import type { Metadata } from "next";

import { Filters, type FilterState } from "@/components/products/filters";
import { Pagination } from "@/components/products/pagination";
import { ProductGrid } from "@/components/products/product-card";
import { ResultsAnnouncer } from "@/components/products/results-announcer";
import { serverGet } from "@/lib/server-api";
import type { Category, ProductPage } from "@/lib/types";

export const metadata: Metadata = { title: "Shop" };

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const sp = await searchParams;
  const state: FilterState = {
    q: one(sp.q)?.trim() || undefined,
    category: one(sp.category) || undefined,
    min_price: one(sp.min_price) || undefined,
    max_price: one(sp.max_price) || undefined,
    in_stock: one(sp.in_stock) === "true",
    sort: one(sp.sort) || undefined,
    semantic: one(sp.semantic) === "true",
    attr: ([] as string[]).concat(sp.attr ?? []).filter(Boolean),
  };
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.category) params.set("category", state.category);
  if (state.min_price) params.set("min_price", state.min_price);
  if (state.max_price) params.set("max_price", state.max_price);
  if (state.in_stock) params.set("in_stock", "true");
  if (state.sort) params.set("sort", state.sort);
  if (state.semantic) params.set("semantic", "true");
  state.attr.forEach((a) => params.append("attr", a));

  const query = new URLSearchParams(params);
  query.set("page", String(page));
  query.set("page_size", "12");

  let results: ProductPage | null = null;
  let error: string | null = null;
  try {
    results = await serverGet<ProductPage>(`/products?${query}`);
  } catch {
    error = "We couldn't load products for these filters. Try clearing some filters.";
  }
  const categories = (await serverGet<Category[]>("/categories")) ?? [];
  const categoryName = categories
    .flatMap((c) => [c, ...c.children])
    .find((c) => c.slug === state.category)?.name;

  const title = state.q ? `Results for “${state.q}”` : categoryName ?? "All products";
  const total = results?.total ?? 0;
  const summary = results
    ? `${total} ${total === 1 ? "product" : "products"} found${results.pages > 1 ? `, page ${page} of ${results.pages}` : ""}.`
    : "";

  return (
    <div className="grid gap-8 md:grid-cols-[17rem_1fr]">
      <aside className="order-last md:order-none">
        <Filters state={state} facets={results?.facets ?? []} categories={categories} />
      </aside>
      <section aria-labelledby="results-heading">
        <h1 id="results-heading" className="text-4xl font-extrabold sm:text-5xl">
          {title}
        </h1>
        {error ? (
          <p role="alert" className="mt-4 text-destructive">{error}</p>
        ) : (
          <>
            <p className="mt-2 mb-6 text-lg text-muted-foreground">
              {summary} {total > 0 && <span>Say a number, like “number two”, to hear about a product.</span>}
            </p>
            <ResultsAnnouncer message={`${title}. ${summary}`} />
            {total === 0 ? (
              <div className="sticker bg-blush p-6">
                <p className="text-xl font-extrabold">Nothing matches that.</p>
                <p className="mt-1">Try different words, remove a filter, or say “show me everything”.</p>
              </div>
            ) : (
              <ProductGrid products={results!.items} headingLevel={2} />
            )}
            <Pagination page={page} pages={results?.pages ?? 0} params={params} />
          </>
        )}
      </section>
    </div>
  );
}
