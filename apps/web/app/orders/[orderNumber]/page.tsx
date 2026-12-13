"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";

import { formatAddress } from "@/components/forms/address-form";
import { PayButton } from "@/components/orders/pay-button";
import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, formatPrice, ORDER_STATUS_LABEL } from "@/lib/format";
import type { Order } from "@/lib/types";

export default function OrderDetailPage({ params }: PageProps<"/orders/[orderNumber]">) {
  const { orderNumber } = use(params);
  const { ready } = useRequireAuth();
  const { announce } = useAnnouncer();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    api<Order>(`/orders/${orderNumber}`)
      .then(setOrder)
      .catch((e) => setError(e instanceof ApiError && e.status === 404 ? "Order not found." : errorMessage(e)));
  }, [ready, orderNumber]);

  if (error) return <p role="alert">{error}</p>;
  if (!order) return <p role="status">Loading order…</p>;

  const unpaid = order.status === "PENDING_PAYMENT" || order.status === "PAYMENT_FAILED";
  const cod = order.payment_method === "COD";
  const codCancellable = cod && order.status === "PROCESSING";

  async function cancel() {
    if (!window.confirm("Cancel this order? Reserved items will be released.")) return;
    try {
      const o = await api<Order>(`/orders/${orderNumber}/cancel`, { method: "POST" });
      setOrder(o);
      announce(`Order ${orderNumber} cancelled.`);
    } catch (e) {
      announce(errorMessage(e), { politeness: "assertive" });
      setError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <p><Link href="/orders" className="underline underline-offset-4">Back to your orders</Link></p>
      <h1 className="text-4xl font-extrabold">Order {order.order_number}</h1>
      {codCancellable && (
        <div className="sticker bg-mint p-5">
          <p className="text-xl font-extrabold">Order confirmed</p>
          <p className="mt-1">Please keep {formatPrice(order.total)} ready to pay in cash when it arrives.</p>
        </div>
      )}
      <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
        <dt className="font-medium">Status</dt><dd>{ORDER_STATUS_LABEL[order.status]}</dd>
        <dt className="font-medium">Payment</dt><dd>{cod ? "Cash on delivery" : "Online"}</dd>
        <dt className="font-medium">Placed</dt><dd>{formatDate(order.created_at)}</dd>
        {order.paid_at && (<><dt className="font-medium">Paid</dt><dd>{formatDate(order.paid_at)}</dd></>)}
        <dt className="font-medium">Delivery address</dt><dd>{formatAddress(order.shipping_address)}</dd>
      </dl>

      {unpaid && (
        <section aria-labelledby="pay-heading" className="sticker p-5 space-y-3">
          <h2 id="pay-heading" className="text-2xl font-extrabold">Payment</h2>
          {order.status === "PAYMENT_FAILED" && <p>Your last payment attempt failed. You can try again.</p>}
          <PayButton orderNumber={order.order_number} onPaid={setOrder} />
          <Button variant="outline" onClick={cancel}>Cancel order</Button>
        </section>
      )}

      {codCancellable && (
        <p><Button variant="outline" onClick={cancel}>Cancel order</Button></p>
      )}

      <section aria-labelledby="items-heading">
        <h2 id="items-heading" className="text-2xl font-extrabold mb-2">Items</h2>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-2">Product</th>
              <th scope="col" className="py-2 text-right">Price</th>
              <th scope="col" className="py-2 text-right">Quantity</th>
              <th scope="col" className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={i.product_slug} className="border-b">
                <th scope="row" className="py-2 font-normal">{i.product_name}</th>
                <td className="py-2 text-right">{formatPrice(i.unit_price)}</td>
                <td className="py-2 text-right">{i.quantity}</td>
                <td className="py-2 text-right">{formatPrice(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row" colSpan={3} className="py-1 text-right font-normal">Subtotal</th>
              <td className="py-1 text-right">{formatPrice(order.subtotal)}</td></tr>
            <tr><th scope="row" colSpan={3} className="py-1 text-right font-normal">Shipping</th>
              <td className="py-1 text-right">{formatPrice(order.shipping_fee)}</td></tr>
            <tr><th scope="row" colSpan={3} className="py-1 text-right">Total</th>
              <td className="py-1 text-right font-semibold">{formatPrice(order.total)}</td></tr>
          </tfoot>
        </table>
      </section>
    </div>
  );
}
