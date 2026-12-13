import Image from "next/image";
import Link from "next/link";

import { formatPrice } from "@/lib/format";
import type { ProductListItem } from "@/lib/types";

/**
 * A product in a list. The big number matches what the voice assistant reads
 * out ("2: Nike Running Shoes"), so a blind shopper and a sighted helper can
 * talk about the same product. The data attributes let the assistant read the
 * list on screen.
 */
/** Built-in SVG illustrations are tiny and served as-is; photos go through the optimiser. */
export function isIllustration(url: string) {
  return url.startsWith("/") && url.endsWith(".svg");
}

export function ProductCard({
  product,
  number,
  headingLevel = 3,
}: {
  product: ProductListItem;
  number: number;
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <article
      data-product-slug={product.slug}
      data-product-name={product.name}
      data-product-price={product.price}
      data-product-in-stock={String(product.in_stock)}
      className="sticker sticker-hover group relative flex h-full flex-col overflow-hidden"
    >
      <div className="relative aspect-[4/3] overflow-hidden border-b-2 border-ink bg-muted">
        {product.primary_image ? (
          <Image
            src={product.primary_image.image_url}
            alt=""
            width={480}
            height={360}
            unoptimized={isIllustration(product.primary_image.image_url)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : null}
        <span
          aria-hidden="true"
          className="font-display absolute left-3 top-3 grid size-12 place-items-center rounded-full border-2 border-ink bg-marigold text-2xl font-extrabold"
        >
          {number}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="eyebrow text-muted-foreground">{product.category.name}</p>
        <Heading className="mt-1 text-xl font-extrabold leading-snug">
          {/* The whole card is clickable through this link's ::after overlay. */}
          <Link href={`/products/${product.slug}`} className="after:absolute after:inset-0 focus-visible:outline-none">
            <span className="sr-only">Number {number}: </span>
            {product.name}
          </Link>
        </Heading>
        <p className="mt-auto flex items-end justify-between gap-2 pt-4">
          <span className="font-display text-2xl font-extrabold">{formatPrice(product.price)}</span>
          <span
            className={
              product.in_stock
                ? "rounded-full bg-mint px-3 py-1 text-sm font-bold text-success"
                : "rounded-full bg-blush px-3 py-1 text-sm font-bold text-destructive"
            }
          >
            {product.in_stock ? "In stock" : "Sold out"}
          </span>
        </p>
      </div>
    </article>
  );
}

export function ProductGrid({
  products,
  headingLevel = 3,
  start = 1,
}: {
  products: ProductListItem[];
  headingLevel?: 2 | 3;
  /** Number of the first card, when paginated. */
  start?: number;
}) {
  return (
    <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((p, i) => (
        <li key={p.id}>
          <ProductCard product={p} number={start + i} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
