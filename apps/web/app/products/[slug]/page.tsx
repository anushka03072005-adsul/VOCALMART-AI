import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ListenButton } from "@/components/a11y/listen-button";
import { AddToCart } from "@/components/products/add-to-cart";
import { isIllustration } from "@/components/products/product-card";
import { SayChip } from "@/components/voice/say-chip";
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
    ? "Sold out"
    : product.stock_quantity <= 5
      ? `Only ${product.stock_quantity} left`
      : "In stock";

  return (
    <article className="grid gap-10 lg:grid-cols-[1.1fr_1fr]">
      <nav aria-label="Breadcrumb" className="lg:col-span-2 font-bold">
        <ol className="flex flex-wrap items-center gap-2">
          <li><Link href="/products" className="underline">Shop</Link> <span aria-hidden="true">/</span></li>
          <li>
            <Link href={`/products?category=${product.category.slug}`} className="underline">
              {product.category.name}
            </Link>{" "}
            <span aria-hidden="true">/</span>
          </li>
          <li aria-current="page" className="text-muted-foreground">{product.name}</li>
        </ol>
      </nav>

      <section aria-label="Product images" className="space-y-4">
        {product.images.length ? (
          product.images.map((img) => (
            <Image
              key={img.id}
              src={img.image_url}
              alt={img.alt_text || product.name}
              width={900}
              height={675}
              unoptimized={isIllustration(img.image_url)}
              className="sticker w-full object-cover"
              priority={img.is_primary}
            />
          ))
        ) : (
          <p className="sticker bg-muted p-16 text-center">No images available.</p>
        )}
      </section>

      <div className="space-y-8">
        <header>
          <p className="eyebrow text-violet">{product.category.name}</p>
          <h1 className="mt-2 text-4xl font-extrabold sm:text-5xl">{product.name}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="font-display text-4xl font-extrabold">{formatPrice(product.price)}</p>
            <p
              className={
                product.in_stock
                  ? "rounded-full bg-mint px-3 py-1 font-bold text-success"
                  : "rounded-full bg-blush px-3 py-1 font-bold text-destructive"
              }
            >
              {stockText}
            </p>
          </div>
        </header>

        <AddToCart productId={product.id} productName={product.name} stock={product.stock_quantity} />

        <section aria-labelledby="say-heading" className="sticker bg-marigold p-5">
          <h2 id="say-heading" className="text-xl font-extrabold">Say it instead</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {product.in_stock && <li><SayChip phrase="Add it to my cart" /></li>}
            <li><SayChip phrase="Describe it" /></li>
            <li><SayChip phrase="How much is it?" /></li>
            <li><SayChip phrase="Next" /></li>
          </ul>
        </section>

        <section aria-labelledby="summary-heading" className="sticker p-5">
          <h2 id="summary-heading" className="text-xl font-extrabold">Spoken summary</h2>
          <p className="mt-2 text-muted-foreground">{product.accessible_description}</p>
          <div className="mt-4">
            <ListenButton text={product.accessible_description} />
          </div>
        </section>

        {product.description && (
          <section aria-labelledby="desc-heading">
            <h2 id="desc-heading" className="text-2xl font-extrabold">Description</h2>
            <p className="mt-2 text-lg">{product.description}</p>
          </section>
        )}

        {product.attributes.length > 0 && (
          <section aria-labelledby="spec-heading">
            <h2 id="spec-heading" className="text-2xl font-extrabold">Details</h2>
            <table className="mt-3 w-full overflow-hidden text-left">
              <caption className="sr-only">Details of {product.name}</caption>
              <tbody>
                {product.attributes.map((a) => (
                  <tr key={a.attribute_slug} className="border-b-2 border-ink/10">
                    <th scope="row" className="py-3 pr-4 font-bold">{a.attribute}</th>
                    <td className="py-3">{a.value}</td>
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
