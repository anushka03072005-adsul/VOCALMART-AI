import Image from "next/image";
import Link from "next/link";

import { formatPrice } from "@/lib/format";
import type { ProductListItem } from "@/lib/types";

export function ProductCard({ product, headingLevel = 3 }: { product: ProductListItem; headingLevel?: 2 | 3 }) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <article className="group relative flex flex-col rounded-xl border bg-card p-3 focus-within:ring-2 focus-within:ring-foreground">
      <div className="aspect-square overflow-hidden rounded-lg bg-muted">
        {product.primary_image ? (
          <Image
            src={product.primary_image.image_url}
            alt=""
            width={400}
            height={400}
            className="h-full w-full object-cover"
          />
        ) : null}
      </div>
      <Heading className="mt-3 font-semibold leading-snug">
        {/* The whole card is clickable through this link's ::after overlay. */}
        <Link href={`/products/${product.slug}`} className="after:absolute after:inset-0 focus-visible:outline-none">
          {product.name}
        </Link>
      </Heading>
      <p className="text-sm text-muted-foreground">{product.category.name}</p>
      <p className="mt-auto pt-2 flex items-center justify-between">
        <span className="font-semibold">{formatPrice(product.price)}</span>
        <span className={product.in_stock ? "text-sm text-green-800" : "text-sm text-destructive"}>
          {product.in_stock ? "In stock" : "Out of stock"}
        </span>
      </p>
    </article>
  );
}

export function ProductGrid({ products, headingLevel = 3 }: { products: ProductListItem[]; headingLevel?: 2 | 3 }) {
  return (
    <ul className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((p) => (
        <li key={p.id}>
          <ProductCard product={p} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
