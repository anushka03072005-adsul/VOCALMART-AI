import Link from "next/link";

import { Price, Rating } from "@/components/products/price";
import type { ProductListItem } from "@/lib/types";

/**
 * A product in a list. The number matches what the voice assistant reads out
 * ("2: iPhone 13 Pro"), so a blind shopper and a sighted helper can talk about
 * the same product. The data attributes let the assistant read the list on screen.
 */
export function productImage(product: ProductListItem): string | null {
  return product.thumbnail_url ?? product.primary_image?.image_url ?? null;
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
  const image = productImage(product);
  const lowStock = product.in_stock && product.stock_quantity <= 5;
  return (
    <article
      data-product-slug={product.slug}
      data-product-name={product.name}
      data-product-price={product.price}
      data-product-in-stock={String(product.in_stock)}
      className="sticker sticker-hover group relative flex h-full flex-col overflow-hidden"
    >
      <div className="relative grid aspect-square place-items-center bg-[#f7f8fa] p-4">
        {image && (
          // Plain <img>: product photos are already sized webp files from a CDN,
          // and skipping the image optimiser saves memory and time on the server.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            width={300}
            height={300}
            className="h-full w-full object-contain mix-blend-multiply transition-transform duration-300 group-hover:scale-[1.04]"
          />
        )}
        <span
          aria-hidden="true"
          className="absolute left-2.5 top-2.5 grid min-w-8 place-items-center rounded-md bg-navy px-2 py-1 text-sm font-bold text-white"
        >
          {number}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <Heading className="line-clamp-2 text-base font-semibold leading-snug">
          {/* The whole card is clickable through this link's ::after overlay. */}
          <Link
            href={`/products/${product.slug}`}
            className="after:absolute after:inset-0 hover:text-[#b25e00] focus-visible:outline-none"
          >
            <span className="sr-only">Number {number}: </span>
            {product.name}
          </Link>
        </Heading>
        <Rating rating={product.rating} count={product.rating_count} />
        <div className="mt-auto pt-1">
          <Price price={product.price} mrp={product.mrp} />
        </div>
        <p className={product.in_stock ? (lowStock ? "text-sm font-semibold text-deal" : "text-sm text-success") : "text-sm font-semibold text-deal"}>
          {!product.in_stock ? "Currently unavailable" : lowStock ? `Only ${product.stock_quantity} left in stock` : Number(product.price) >= 999 ? "In stock · Free delivery" : "In stock"}
        </p>
      </div>
    </article>
  );
}

export function ProductGrid({
  products,
  headingLevel = 3,
  start = 1,
  columns = 4,
}: {
  products: ProductListItem[];
  headingLevel?: 2 | 3;
  /** Number of the first card, when paginated. */
  start?: number;
  columns?: 3 | 4 | 5;
}) {
  const cols = { 3: "lg:grid-cols-3 xl:grid-cols-4", 4: "lg:grid-cols-4", 5: "lg:grid-cols-4 xl:grid-cols-5" }[columns];
  return (
    <ul className={`grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 ${cols}`}>
      {products.map((p, i) => (
        <li key={p.id}>
          <ProductCard product={p} number={start + i} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
