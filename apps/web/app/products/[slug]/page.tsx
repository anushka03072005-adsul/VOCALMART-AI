import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ListenButton } from "@/components/a11y/listen-button";
import { AddToCart } from "@/components/products/add-to-cart";
import { Gallery } from "@/components/products/gallery";
import { Price, Rating } from "@/components/products/price";
import { SayChip } from "@/components/voice/say-chip";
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

  const lowStock = product.in_stock && product.stock_quantity <= 5;
  const freeDelivery = Number(product.price) >= 999;

  return (
    <article className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
          <li><Link href="/products" className="hover:underline">All products</Link> <span aria-hidden="true">›</span></li>
          <li>
            <Link href={`/products?category=${product.category.slug}`} className="hover:underline">
              {product.category.name}
            </Link>{" "}
            <span aria-hidden="true">›</span>
          </li>
          <li aria-current="page" className="text-foreground">{product.name}</li>
        </ol>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_300px]">
        <section aria-label="Product photos">
          <Gallery images={product.images} name={product.name} />
        </section>

        <div className="space-y-5">
          <header className="space-y-2 border-b border-border pb-4">
            <h1 className="text-2xl font-semibold leading-tight sm:text-3xl">{product.name}</h1>
            {product.attributes.find((a) => a.attribute_slug === "brand") && (
              <p className="text-sm text-[#0a58b3]">
                Brand: {product.attributes.find((a) => a.attribute_slug === "brand")!.value}
              </p>
            )}
            <Rating rating={product.rating} count={product.rating_count} className="text-base" />
          </header>

          <div className="space-y-1 border-b border-border pb-4">
            <Price price={product.price} mrp={product.mrp} size="lg" />
            <p className="text-sm text-muted-foreground">Inclusive of all taxes</p>
          </div>

          <ul className="grid grid-cols-3 gap-2 border-b border-border pb-4 text-center text-sm">
            <li className="rounded-lg bg-white p-3 shadow-sm"><span aria-hidden="true" className="block text-xl">🚚</span>{freeDelivery ? "Free delivery" : "Fast delivery"}</li>
            <li className="rounded-lg bg-white p-3 shadow-sm"><span aria-hidden="true" className="block text-xl">💵</span>Cash on delivery</li>
            <li className="rounded-lg bg-white p-3 shadow-sm"><span aria-hidden="true" className="block text-xl">↩️</span>Easy returns</li>
          </ul>

          {product.description && (
            <section aria-labelledby="desc-heading">
              <h2 id="desc-heading" className="text-lg font-bold">About this item</h2>
              <p className="mt-1.5">{product.description}</p>
            </section>
          )}

          {product.attributes.length > 0 && (
            <section aria-labelledby="spec-heading">
              <h2 id="spec-heading" className="text-lg font-bold">Product details</h2>
              <table className="mt-2 w-full text-left text-sm">
                <caption className="sr-only">Details of {product.name}</caption>
                <tbody>
                  {product.attributes.map((a) => (
                    <tr key={a.attribute_slug} className="border-b border-border">
                      <th scope="row" className="w-1/3 py-2 pr-4 font-semibold">{a.attribute}</th>
                      <td className="py-2">{a.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section aria-labelledby="summary-heading" className="sticker p-4">
            <h2 id="summary-heading" className="font-bold">Spoken summary</h2>
            <p className="mt-1 text-sm text-muted-foreground">{product.accessible_description}</p>
            <div className="mt-3">
              <ListenButton text={product.accessible_description} />
            </div>
          </section>
        </div>

        <aside aria-label="Buy" className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <div className="sticker space-y-3 p-5">
            <Price price={product.price} mrp={null} />
            <p className="text-sm">
              {freeDelivery ? <><strong>FREE delivery</strong> in 2–4 days.</> : <>Delivery in 2–4 days. Free over ₹999.</>}
            </p>
            <p className={product.in_stock && !lowStock ? "text-lg font-semibold text-success" : "text-lg font-semibold text-deal"}>
              {!product.in_stock ? "Currently unavailable" : lowStock ? `Only ${product.stock_quantity} left in stock` : "In stock"}
            </p>
            <AddToCart productId={product.id} productName={product.name} stock={product.stock_quantity} />
            <p className="text-xs text-muted-foreground">Pay online or with cash on delivery.</p>
          </div>

          <section aria-labelledby="say-heading" className="rounded-xl bg-navy p-5 text-white">
            <h2 id="say-heading" className="font-bold">Say it instead</h2>
            <p className="mt-0.5 text-sm text-white/80">Tap one, or just say it.</p>
            <ul className="mt-3 flex flex-wrap gap-2 text-ink">
              {product.in_stock && <li><SayChip phrase="Add it to my cart" /></li>}
              <li><SayChip phrase="Describe it" /></li>
              <li><SayChip phrase="How much is it?" /></li>
              <li><SayChip phrase="Next" /></li>
            </ul>
          </section>
        </aside>
      </div>
    </article>
  );
}
