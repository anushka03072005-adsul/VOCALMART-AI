"use client";

import Link from "next/link";
import { useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useCart } from "@/components/providers/cart";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { errorMessage } from "@/lib/api";
import { formatPrice, spokenPrice } from "@/lib/format";

export default function CartPage() {
  const { ready } = useRequireAuth();
  const { cart, updateItem, removeItem } = useCart();
  const { announce } = useAnnouncer();
  const [error, setError] = useState<string | null>(null);

  if (!ready || !cart) return <p role="status">Loading your cart…</p>;

  async function change(productId: number, name: string, quantity: number) {
    setError(null);
    try {
      const next = quantity <= 0 ? await removeItem(productId) : await updateItem(productId, quantity);
      announce(
        quantity <= 0
          ? `Removed ${name}. Cart total is ${spokenPrice(next.total)}.`
          : `${name} quantity is now ${quantity}. Cart total is ${spokenPrice(next.total)}.`,
      );
    } catch (err) {
      setError(errorMessage(err));
      announce(errorMessage(err), { politeness: "assertive" });
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-extrabold">Your cart</h1>
      <p className="text-lg text-muted-foreground">Say “what’s in my cart” to hear it, or “checkout” when you’re ready.</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {cart.items.length === 0 ? (
        <p>
          Your cart is empty.{" "}
          <Link href="/products" className="underline underline-offset-4">Continue shopping</Link>
        </p>
      ) : (
        <div className="grid gap-8 md:grid-cols-[1fr_20rem]">
          <ul className="sticker divide-y-2 divide-ink/10" aria-label="Cart items">
            {cart.items.map(({ product, quantity, line_total, available }) => (
              <li key={product.id} className="flex flex-wrap items-center gap-4 p-4">
                <div className="flex-1 min-w-48">
                  <h2 className="text-lg font-extrabold">
                    <Link href={`/products/${product.slug}`} className="underline-offset-4 hover:underline">
                      {product.name}
                    </Link>
                  </h2>
                  <p className="text-sm text-muted-foreground">{formatPrice(product.price)} each</p>
                  {!available && (
                    <p className="text-sm text-destructive">
                      Not available in this quantity. Only {product.stock_quantity} in stock.
                    </p>
                  )}
                </div>
                <div role="group" aria-label={`Quantity of ${product.name}`} className="flex items-center gap-2">
                  <Button variant="outline" size="icon" aria-label={`Decrease quantity of ${product.name}`}
                    onClick={() => change(product.id, product.name, quantity - 1)}>
                    −
                  </Button>
                  <span className="w-8 text-center" aria-live="off">{quantity}</span>
                  <Button variant="outline" size="icon" aria-label={`Increase quantity of ${product.name}`}
                    disabled={quantity >= product.stock_quantity}
                    onClick={() => change(product.id, product.name, quantity + 1)}>
                    +
                  </Button>
                </div>
                <p className="w-28 text-right font-semibold">{formatPrice(line_total)}</p>
                <Button variant="ghost" onClick={() => change(product.id, product.name, 0)}>
                  Remove<span className="sr-only"> {product.name}</span>
                </Button>
              </li>
            ))}
          </ul>
          <section aria-labelledby="summary-title" className="sticker p-5 space-y-2 h-fit">
            <h2 id="summary-title" className="text-2xl font-extrabold">Summary</h2>
            <dl className="space-y-1">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatPrice(cart.subtotal)}</dd></div>
              <div className="flex justify-between">
                <dt>Shipping</dt>
                <dd>{Number(cart.shipping_fee) === 0 ? "Free" : formatPrice(cart.shipping_fee)}</dd>
              </div>
              <div className="flex justify-between border-t pt-2 font-semibold text-lg">
                <dt>Total</dt><dd>{formatPrice(cart.total)}</dd>
              </div>
            </dl>
            <Link href="/checkout" className={buttonVariants({ size: "lg", className: "w-full mt-2" })}>
              Proceed to checkout
            </Link>
          </section>
        </div>
      )}
    </div>
  );
}
