import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ListenButton } from "@/components/a11y/listen-button";
import { AddToCart } from "@/components/products/add-to-cart";
import { formatPrice } from "@/lib/format";
import { serverGet } from "@/lib/server-api";
import type { ProductDetail } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await serverGet<ProductDetail>(`/products/${slug}`);
  return { title: product?.name ?? "Product not found", description: product?.description ?? undefined };
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  const { slug } = await params;
  const product = await serverGet<ProductDetail>(`/products/${slug}`);
  if (!product) notFound();

  const stockText = !product.in_stock
    ? "Out of stock"
    : product.stock_quantity <= 5
      ? `Only ${product.stock_quantity} left`
      : "In stock";

  return (
    <article className="grid gap-8 md:grid-cols-2">
      <nav aria-label="Breadcrumb" className="md:col-span-2 text-sm">
        <ol className="flex flex-wrap gap-2">
          <li><Link href="/products" className="underline underline-offset-4">Shop</Link> <span aria-hidden="true">/</span></li>
          <li>
            <Link href={`/products?category=${product.category.slug}`} className="underline underline-offset-4">
              {product.category.name}
            </Link>{" "}
            <span aria-hidden="true">/</span>
          </li>
          <li aria-current="page">{product.name}</li>
        </ol>
      </nav>

      <section aria-label="Product images">
        {product.images.length ? (
          <ul className="space-y-3">
            {product.images.map((img) => (
              <li key={img.id}>
                <Image
                  src={img.image_url}
                  alt={img.alt_text || product.name}
                  width={800}
                  height={800}
                  className="w-full rounded-xl border"
                  priority={img.is_primary}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-muted p-12 text-center">No images available.</p>
        )}
      </section>

      <div className="space-y-6">
        <header>
          <h1 className="text-3xl font-bold">{product.name}</h1>
          <p className="mt-2 text-2xl font-semibold">{formatPrice(product.price)}</p>
          <p className={product.in_stock ? "text-green-800 font-medium" : "text-destructive font-medium"}>
            {stockText}
          </p>
        </header>

        <AddToCart productId={product.id} productName={product.name} stock={product.stock_quantity} />

        <section aria-labelledby="summary-heading" className="rounded-xl border p-4">
          <h2 id="summary-heading" className="font-semibold">Spoken summary</h2>
          <p className="mt-1 text-muted-foreground">{product.accessible_description}</p>
          <div className="mt-3">
            <ListenButton text={product.accessible_description} />
          </div>
        </section>

        {product.description && (
          <section aria-labelledby="desc-heading">
            <h2 id="desc-heading" className="text-lg font-semibold">Description</h2>
            <p className="mt-1">{product.description}</p>
          </section>
        )}

        {product.attributes.length > 0 && (
          <section aria-labelledby="spec-heading">
            <h2 id="spec-heading" className="text-lg font-semibold">Specifications</h2>
            <table className="mt-2 w-full text-left">
              <caption className="sr-only">Specifications for {product.name}</caption>
              <tbody>
                {product.attributes.map((a) => (
                  <tr key={a.attribute_slug} className="border-t">
                    <th scope="row" className="py-2 pr-4 font-medium">{a.attribute}</th>
                    <td className="py-2">{a.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </article>
  );
}
