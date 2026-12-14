import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import type { Category, Facet } from "@/lib/types";

export interface FilterState {
  q?: string;
  category?: string;
  min_price?: string;
  max_price?: string;
  in_stock?: boolean;
  sort?: string;
  semantic?: boolean;
  attr: string[];
}

/**
 * A plain GET form: works without JavaScript and never changes the page
 * until the user chooses "Apply filters" (WCAG 3.2.2, on input).
 */
export function Filters({
  state,
  facets,
  categories,
}: {
  state: FilterState;
  facets: Facet[];
  categories: Category[];
}) {
  const selected = new Set(state.attr);
  const flat = categories.flatMap((c) => [c, ...c.children]);
  return (
    <form method="get" action="/products" aria-labelledby="filters-heading" className="sticker space-y-6 p-5">
      <h2 id="filters-heading" className="text-xl font-extrabold">
        Filters
      </h2>
      {state.q && <input type="hidden" name="q" value={state.q} />}
      {state.q && (
        <div className="flex items-start gap-2">
          <input id="f-semantic" type="checkbox" name="semantic" value="true" defaultChecked={state.semantic}
            className="mt-1 size-5" aria-describedby="f-semantic-hint" />
          <div>
            <label htmlFor="f-semantic">Search by meaning</label>
            <p id="f-semantic-hint" className="text-sm text-muted-foreground">
              Finds related products even when they don’t use your exact words.
            </p>
          </div>
        </div>
      )}

      <div>
        <label htmlFor="f-category" className="block font-medium mb-1">
          Category
        </label>
        <select
          id="f-category"
          name="category"
          defaultValue={state.category ?? ""}
          className="h-12 w-full rounded-lg border border-input shadow-sm bg-card px-2"
        >
          <option value="">All categories</option>
          {flat.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.parent_id ? `— ${c.name}` : c.name}
            </option>
          ))}
        </select>
      </div>

      <fieldset>
        <legend className="font-medium mb-1">Price in rupees</legend>
        <div className="flex gap-2">
          <div className="flex-1">
            <label htmlFor="f-min" className="block text-sm">Minimum</label>
            <input id="f-min" name="min_price" type="number" min={0} inputMode="numeric"
              defaultValue={state.min_price}
              className="h-12 w-full rounded-lg border border-input shadow-sm bg-card px-2" />
          </div>
          <div className="flex-1">
            <label htmlFor="f-max" className="block text-sm">Maximum</label>
            <input id="f-max" name="max_price" type="number" min={0} inputMode="numeric"
              defaultValue={state.max_price}
              className="h-12 w-full rounded-lg border border-input shadow-sm bg-card px-2" />
          </div>
        </div>
      </fieldset>

      <div className="flex items-center gap-2">
        <input id="f-stock" type="checkbox" name="in_stock" value="true" defaultChecked={state.in_stock}
          className="size-5" />
        <label htmlFor="f-stock">In stock only</label>
      </div>

      {facets.map((facet) => (
        <fieldset key={facet.slug}>
          <legend className="font-medium mb-1">{facet.attribute}</legend>
          <ul className="space-y-1">
            {facet.values.map((v) => {
              const value = `${facet.slug}:${v.slug}`;
              const id = `f-${facet.slug}-${v.slug}`;
              return (
                <li key={value} className="flex items-center gap-2">
                  <input id={id} type="checkbox" name="attr" value={value}
                    defaultChecked={selected.has(value)} className="size-5" />
                  <label htmlFor={id}>
                    {v.value} <span className="text-muted-foreground">({v.count})</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}

      <div>
        <label htmlFor="f-sort" className="block font-medium mb-1">Sort by</label>
        <select id="f-sort" name="sort" defaultValue={state.sort ?? "newest"}
          className="h-12 w-full rounded-lg border border-input shadow-sm bg-card px-2">
          <option value="newest">Newest first</option>
          <option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option>
          <option value="name">Name: A to Z</option>
        </select>
      </div>

      <div className="flex gap-2">
        <button type="submit" className={buttonVariants()}>Apply filters</button>
        <Link href={state.q ? `/products?q=${encodeURIComponent(state.q)}` : "/products"}
          className={buttonVariants({ variant: "outline" })}>
          Clear
        </Link>
      </div>
    </form>
  );
}
