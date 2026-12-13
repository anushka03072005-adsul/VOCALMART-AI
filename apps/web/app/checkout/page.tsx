"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AddressForm, formatAddress } from "@/components/forms/address-form";
import { FormError } from "@/components/forms/field";
import { PayButton } from "@/components/orders/pay-button";
import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useCart } from "@/components/providers/cart";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { api, errorMessage } from "@/lib/api";
import { formatPrice, spokenPrice } from "@/lib/format";
import type { Address, Order, PaymentMethod } from "@/lib/types";

export default function CheckoutPage() {
  const { ready } = useRequireAuth();
  const { cart, refresh } = useCart();
  const { announce } = useAnnouncer();
  const router = useRouter();
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("COD");
  const orderHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!ready) return;
    api<Address[]>("/users/me/addresses").then((list) => {
      setAddresses(list);
      setSelected(list.find((a) => a.is_default)?.id ?? list[0]?.id ?? null);
      if (!list.length) setAdding(true);
    });
  }, [ready]);

  if (!ready || !cart || addresses === null) return <p role="status">Loading checkout…</p>;

  if (order) {
    return (
      <div className="space-y-4 max-w-2xl">
        <h1 ref={orderHeading} tabIndex={-1} className="text-2xl font-bold outline-none">
          Order {order.order_number} placed
        </h1>
        <p>
          Your items are reserved for 30 minutes. Pay {formatPrice(order.total)} to confirm the order.
        </p>
        <PayButton orderNumber={order.order_number} onPaid={(o) => router.push(`/orders/${o.order_number}`)} />
        <p>
          <Link href={`/orders/${order.order_number}`} className="underline underline-offset-4">
            View order details
          </Link>
        </p>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <p>
        Your cart is empty. <Link href="/products" className="underline underline-offset-4">Browse products</Link>
      </p>
    );
  }

  async function placeOrder() {
    if (!selected) {
      setError("Choose a delivery address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const placed = await api<Order>("/orders/checkout", { body: { address_id: selected, payment_method: method } });
      await refresh();
      if (placed.payment_method === "COD") {
        announce(`Order placed. Pay ${spokenPrice(placed.total)} in cash when it arrives.`);
        router.push(`/orders/${placed.order_number}`);
        return;
      }
      setOrder(placed);
      announce(`Order ${placed.order_number} placed. Total ${spokenPrice(placed.total)}. Next, complete payment.`);
      requestAnimationFrame(() => orderHeading.current?.focus());
    } catch (err) {
      setError(errorMessage(err));
      announce(errorMessage(err), { politeness: "assertive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_20rem]">
      <div className="space-y-6">
        <h1 className="text-4xl font-extrabold">Checkout</h1>
        <p className="text-lg text-muted-foreground">Prefer to talk? Say “checkout” and I’ll walk you through it.</p>
        <FormError message={error} />
        <section aria-labelledby="address-heading" className="space-y-4">
          <h2 id="address-heading" className="text-2xl font-extrabold">1. Delivery address</h2>
          {addresses.length > 0 && (
            <fieldset>
              <legend className="sr-only">Choose a delivery address</legend>
              <ul className="space-y-2">
                {addresses.map((a) => (
                  <li key={a.id} className="flex gap-3 rounded-lg border border-input shadow-sm bg-card p-4">
                    <input type="radio" id={`addr-${a.id}`} name="address" className="mt-1 size-5"
                      checked={selected === a.id} onChange={() => setSelected(a.id)} />
                    <label htmlFor={`addr-${a.id}`}>
                      <span className="font-medium">{a.label}{a.is_default ? " (default)" : ""}</span>
                      <span className="block text-muted-foreground">{formatAddress(a)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          {adding ? (
            <AddressForm
              onSaved={(a) => {
                setAddresses((prev) => [...(prev ?? []), a]);
                setSelected(a.id);
                setAdding(false);
                announce(`Address ${a.label} saved and selected.`);
              }}
              onCancel={addresses.length ? () => setAdding(false) : undefined}
            />
          ) : (
            <Button variant="outline" onClick={() => setAdding(true)}>Add a new address</Button>
          )}
        </section>
        <section aria-labelledby="payment-heading" className="space-y-4">
          <h2 id="payment-heading" className="text-2xl font-extrabold">2. Payment</h2>
          <fieldset>
            <legend className="sr-only">Choose how to pay</legend>
            <ul className="grid gap-3 sm:grid-cols-2">
              {([
                ["COD", "Cash on delivery", "Pay when it arrives. Works fully by voice."],
                ["ONLINE", "Pay online", "UPI, cards or net banking through Razorpay."],
              ] as const).map(([value, label, hint]) => (
                <li key={value}>
                  <label
                    htmlFor={`pay-${value}`}
                    className="flex h-full cursor-pointer gap-3 rounded-lg border border-input shadow-sm bg-card p-4 has-checked:bg-marigold"
                  >
                    <input type="radio" id={`pay-${value}`} name="payment" className="mt-1 size-5 accent-ink"
                      checked={method === value} onChange={() => setMethod(value)} />
                    <span>
                      <span className="block font-bold">{label}</span>
                      <span className="block text-sm">{hint}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </section>
      </div>
      <section aria-labelledby="checkout-summary" className="sticker p-5 space-y-3 h-fit">
        <h2 id="checkout-summary" className="text-2xl font-extrabold">Summary</h2>
        <ul className="space-y-1 text-sm">
          {cart.items.map((i) => (
            <li key={i.product.id} className="flex justify-between gap-2">
              <span>{i.product.name} × {i.quantity}</span>
              <span>{formatPrice(i.line_total)}</span>
            </li>
          ))}
        </ul>
        <dl className="border-t pt-2 space-y-1">
          <div className="flex justify-between"><dt>Shipping</dt>
            <dd>{Number(cart.shipping_fee) === 0 ? "Free" : formatPrice(cart.shipping_fee)}</dd></div>
          <div className="flex justify-between font-semibold text-lg"><dt>Total</dt><dd>{formatPrice(cart.total)}</dd></div>
        </dl>
        <Button size="lg" className="w-full" onClick={placeOrder} disabled={busy || adding}>
          {busy ? "Placing order…" : method === "COD" ? "Place order, pay on delivery" : "Place order and pay"}
        </Button>
      </section>
    </div>
  );
}
