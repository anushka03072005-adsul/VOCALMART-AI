"use client";

import type { RazorpayCheckout } from "./types";

interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void };
  }
}

let loading: Promise<void> | null = null;

/** Load Razorpay's script once; call early (e.g. when a Pay button appears) so the window opens at once. */
export function loadScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.async = true;
    s.onerror = () => {
      loading = null; // allow a retry
      reject(new Error("Could not load the payment window. Check your connection."));
    };
    document.body.appendChild(s);
  });
  return loading;
}

/** Opens Razorpay Checkout; resolves with the signed result, rejects if dismissed or failed. */
export async function openRazorpay(checkout: RazorpayCheckout): Promise<RazorpaySuccess> {
  await loadScript();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: checkout.key_id,
      amount: checkout.amount,
      currency: checkout.currency,
      order_id: checkout.razorpay_order_id,
      name: "VocaMart",
      description:
        checkout.parts > 1
          ? `Order ${checkout.order_number}, payment ${checkout.part} of ${checkout.parts}`
          : `Order ${checkout.order_number}`,
      prefill: { name: checkout.name, email: checkout.email },
      handler: (res: RazorpaySuccess) => resolve(res),
      modal: { ondismiss: () => reject(new Error("Payment window closed before payment was completed.")) },
    });
    rzp.on("payment.failed", (r: unknown) => {
      const desc = (r as { error?: { description?: string } }).error?.description;
      reject(new Error(desc || "Payment failed."));
    });
    rzp.open();
  });
}
