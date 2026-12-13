"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useAuth } from "@/components/providers/auth";
import { useCart } from "@/components/providers/cart";
import { errorMessage } from "@/lib/api";

export function AddToCart({ productId, productName, stock }: { productId: number; productName: string; stock: number }) {
  const { user } = useAuth();
  const { addItem } = useCart();
  const { announce } = useAnnouncer();
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (stock <= 0) {
    return <p className="font-medium text-destructive">This product is out of stock.</p>;
  }
  if (!user) {
    return (
      <p>
        <Link href="/login" className="underline underline-offset-4 font-medium">
          Sign in
        </Link>{" "}
        to add this product to your cart.
      </p>
    );
  }

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cart = await addItem(productId, quantity);
      announce(
        `Added ${quantity} ${productName} to your cart. Your cart now has ${cart.item_count} ${cart.item_count === 1 ? "item" : "items"}.`,
      );
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      announce(msg, { politeness: "assertive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onAdd} className="space-y-3">
      <div>
        <label htmlFor="qty" className="block text-sm font-semibold">
          Quantity
        </label>
        <input
          id="qty"
          type="number"
          min={1}
          max={Math.min(stock, 100)}
          value={quantity}
          onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
          className="h-11 w-24 rounded-lg border border-input bg-card px-3 text-lg shadow-sm"
        />
      </div>
      <Button type="submit" size="lg" variant="secondary" disabled={busy} className="w-full">
        {busy ? "Adding…" : "Add to cart"}
      </Button>
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
