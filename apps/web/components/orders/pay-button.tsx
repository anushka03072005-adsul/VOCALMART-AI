"use client";

import { useEffect, useState } from "react";
import { preconnect } from "react-dom";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { api, errorMessage } from "@/lib/api";
import { loadScript, openRazorpay } from "@/lib/razorpay";
import type { Order, RazorpayCheckout } from "@/lib/types";

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
const UNPAID = ["PENDING_PAYMENT", "PAYMENT_FAILED"];

export function PayButton({ orderNumber, onPaid }: { orderNumber: string; onPaid: (order: Order) => void }) {
  const { announce } = useAnnouncer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  // Get Razorpay ready while the page is read, so "Pay now" opens the window at once.
  preconnect("https://checkout.razorpay.com");
  preconnect("https://api.razorpay.com");
  useEffect(() => {
    void loadScript().catch(() => undefined);
  }, []);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      // Razorpay takes at most 5 lakh in one payment, so bigger orders are paid in
      // parts: one secure window after another until the whole amount is in.
      for (;;) {
        const checkout = await api<RazorpayCheckout>("/payments/razorpay/order", {
          body: { order_number: orderNumber },
        });
        if (checkout.parts > 1) {
          const note =
            `Payment ${checkout.part} of ${checkout.parts}: ${rupees(checkout.amount)} ` +
            `of ${rupees(checkout.order_total)}. Razorpay takes up to ₹5,00,000 at a time.`;
          setProgress(note);
          announce(`${note} Opening the secure payment window.`);
        } else {
          announce("Opening the secure payment window.");
        }
        const result = await openRazorpay(checkout);
        const order = await api<Order>("/payments/razorpay/verify", { body: result });
        if (!UNPAID.includes(order.status)) {
          setProgress(null);
          announce(`Payment successful. Order ${orderNumber} is confirmed.`, { politeness: "assertive" });
          onPaid(order);
          return;
        }
        announce(`Payment ${checkout.part} of ${checkout.parts} received. Next part.`, { politeness: "assertive" });
      }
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
      {progress && <p className="text-muted-foreground" aria-live="polite">{progress}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  );
}
