import Link from "next/link";

import { ProductGrid } from "@/components/products/product-card";
import { buttonVariants } from "@/components/ui/button";
import { SayChip } from "@/components/voice/say-chip";
import { serverGet } from "@/lib/server-api";
import type { Category, ProductPage } from "@/lib/types";

const TILE_COLORS = ["bg-mint", "bg-blush", "bg-sky", "bg-[#ffe7ad]", "bg-[#f3d5ee]", "bg-[#e2efc6]"];

const STEPS = [
  { title: "Press any key", body: "Or tap anywhere. That one press is the only one you need." },
  { title: "Say what you want", body: "“Show me shoes under 3000.” I read the results back as a numbered list." },
  { title: "Pick, add, done", body: "“Number two.” “Add it to my cart.” “Checkout.” Pay cash on delivery." },
];

export default async function Home() {
  const [categories, latest] = await Promise.all([
    serverGet<Category[]>("/categories"),
    serverGet<ProductPage>("/products?page_size=6&sort=newest"),
  ]);

  return (
    <div className="space-y-20">
      <section aria-labelledby="hero-heading" className="grid items-center gap-10 pt-4 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <p className="eyebrow text-violet">Voice-first shopping</p>
          <h1 id="hero-heading" className="mt-3 text-5xl font-extrabold sm:text-7xl">
            Don’t search. <span className="scribble">Just&nbsp;say&nbsp;it.</span>
          </h1>
          <p className="mt-6 max-w-xl text-xl text-muted-foreground">
            VocaMart is a store you can use entirely with your voice, no mouse, no screen needed. It listens, reads
            results aloud, and takes you all the way to your doorstep.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/products" className={buttonVariants({ size: "lg" })}>
              Browse the store
            </Link>
            <Link href="/accessibility" className={buttonVariants({ size: "lg", variant: "outline" })}>
              Everything you can say
            </Link>
          </div>
        </div>

        <div className="sticker relative bg-violet p-6 text-white sm:p-8" aria-labelledby="try-heading">
          <h2 id="try-heading" className="text-2xl font-extrabold">Try one</h2>
          <p className="mt-1 text-white/85">Say it out loud, or press a bubble.</p>
          <ul className="mt-5 flex flex-col items-start gap-3 text-ink">
            <li><SayChip phrase="Show me electronics under 30000" /></li>
            <li className="self-end"><SayChip phrase="Find running shoes" /></li>
            <li><SayChip phrase="What's in my cart?" /></li>
            <li className="self-end"><SayChip phrase="Help" /></li>
          </ul>
        </div>
      </section>

      <section aria-labelledby="how-heading">
        <h2 id="how-heading" className="text-3xl font-extrabold">How it works</h2>
        <ol className="mt-6 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="sticker p-6">
              <span aria-hidden="true" className="font-display text-6xl font-extrabold text-violet">{i + 1}</span>
              <h3 className="mt-2 text-xl font-extrabold">{s.title}</h3>
              <p className="mt-1 text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="categories-heading">
        <h2 id="categories-heading" className="text-3xl font-extrabold">Shop by category</h2>
        <ul className="mt-6 grid gap-5 sm:grid-cols-3">
          {(categories ?? []).map((c, i) => (
            <li key={c.id}>
              <Link
                href={`/products?category=${c.slug}`}
                className={`sticker sticker-hover flex min-h-40 flex-col justify-between p-6 ${TILE_COLORS[i % TILE_COLORS.length]}`}
              >
                <span className="font-display text-3xl font-extrabold">{c.name}</span>
                <span className="text-ink/80">
                  {c.description ?? `Say “show me ${c.name.toLowerCase()}”`}
                  <span aria-hidden="true" className="ml-2 font-bold">→</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="latest-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="latest-heading" className="text-3xl font-extrabold">New arrivals</h2>
          <p className="text-muted-foreground">Say a number to hear about one.</p>
        </div>
        <div className="mt-6">
          <ProductGrid products={latest?.items ?? []} />
        </div>
      </section>
    </div>
  );
}
