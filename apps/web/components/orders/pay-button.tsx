"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { api, errorMessage } from "@/lib/api";
import { openRazorpay } from "@/lib/razorpay";
import type { Order, RazorpayCheckout } from "@/lib/types";

export function PayButton({ orderNumber, onPaid }: { orderNumber: string; onPaid: (order: Order) => void }) {
  const { announce } = useAnnouncer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const checkout = await api<RazorpayCheckout>("/payments/razorpay/order", {
        body: { order_number: orderNumber },
      });
      announce("Opening the secure payment window.");
      const result = await openRazorpay(checkout);
      const order = await api<Order>("/payments/razorpay/verify", { body: result });
      announce(`Payment successful. Order ${orderNumber} is confirmed.`, { politeness: "assertive" });
      onPaid(order);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      announce(msg, { politeness: "assertive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button size="lg" onClick={pay} disabled={busy}>
        {busy ? "Processing payment…" : "Pay now"}
      </Button>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  );
}
