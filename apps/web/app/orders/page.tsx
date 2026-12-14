"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useRequireAuth } from "@/hooks/use-require-auth";
import { api } from "@/lib/api";
import { formatDate, formatPrice, ORDER_STATUS_LABEL } from "@/lib/format";
import type { Order } from "@/lib/types";

export default function OrdersPage() {
  const { ready } = useRequireAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);

  useEffect(() => {
    if (ready) api<Order[]>("/orders").then(setOrders);
  }, [ready]);

  if (!orders) return <p role="status">Loading your orders…</p>;

  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-extrabold">Your orders</h1>
      <p className="text-lg text-muted-foreground">Say “my orders” to hear them.</p>
      {orders.length === 0 ? (
        <p>You haven’t placed any orders yet.</p>
      ) : (
        <table className="w-full text-left">
          <caption className="sr-only">Your orders, newest first</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-2">Order</th>
              <th scope="col" className="py-2">Placed</th>
              <th scope="col" className="py-2">Status</th>
              <th scope="col" className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.order_number} className="border-b">
                <th scope="row" className="py-3 font-medium">
                  <Link href={`/orders/${o.order_number}`} className="underline underline-offset-4">
                    {o.order_number}
                  </Link>
                </th>
                <td className="py-3">{formatDate(o.created_at)}</td>
                <td className="py-3">{ORDER_STATUS_LABEL[o.status]}</td>
                <td className="py-3 text-right">{formatPrice(o.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
