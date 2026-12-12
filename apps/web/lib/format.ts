const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

export function formatPrice(value: string | number): string {
  return inr.format(Number(value));
}

/** Price written out for speech, e.g. "2,999 rupees". */
export function spokenPrice(value: string | number): string {
  const n = Number(value);
  const rupees = Math.trunc(n);
  const paise = Math.round((n - rupees) * 100);
  return `${rupees.toLocaleString("en-IN")} rupees${paise ? ` and ${paise} paise` : ""}`;
}

export function formatDate(value: string): string {
  // Backend timestamps are naive UTC.
  const d = new Date(value.endsWith("Z") ? value : `${value}Z`);
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  PAYMENT_FAILED: "Payment failed",
};
