"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { ProductForm } from "@/components/admin/product-form";
import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatPrice, ORDER_STATUS_LABEL } from "@/lib/format";
import type { Category, Order, OrderStatus, ProductDetail, ProductPage } from "@/lib/types";

const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ["PAID", "CANCELLED"],
  PAYMENT_FAILED: ["PAID", "CANCELLED"],
  PAID: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export default function AdminPage() {
  const { ready } = useRequireAuth("ADMIN");
  const { announce } = useAnnouncer();
  const [products, setProducts] = useState<ProductPage | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, o, c] = await Promise.all([
      api<ProductPage>("/admin/products?page_size=100"),
      api<Order[]>("/admin/orders"),
      api<Category[]>("/categories"),
    ]);
    setProducts(p);
    setOrders(o);
    setCategories(c);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    if (ready) void load();
  }, [ready, load]);

  if (!ready || !products) return <p role="status">Loading admin dashboard…</p>;

  async function togglePublish(id: number, name: string) {
    try {
      const current = await api<ProductDetail>(`/admin/products/${id}`);
      await api(`/admin/products/${id}`, { method: "PATCH", body: { is_published: !current.is_published } });
      announce(`${name} ${current.is_published ? "unpublished" : "published"}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e));
      announce(errorMessage(e), { politeness: "assertive" });
    }
  }

  async function setStatus(order: Order, status: OrderStatus) {
    try {
      await api(`/admin/orders/${order.order_number}/status`, { method: "PATCH", body: { status } });
      announce(`Order ${order.order_number} is now ${ORDER_STATUS_LABEL[status]}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-12">
      <h1 className="text-2xl font-bold">Admin dashboard</h1>
      {error && <p role="alert" className="text-destructive">{error}</p>}

      <section aria-labelledby="products-heading" className="space-y-4">
        <h2 id="products-heading" className="text-xl font-semibold">Products ({products.total})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b">
                <th scope="col" className="py-2">Name</th>
                <th scope="col" className="py-2">Category</th>
                <th scope="col" className="py-2 text-right">Price</th>
                <th scope="col" className="py-2 text-right">Stock</th>
                <th scope="col" className="py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {products.items.map((p) => (
                <tr key={p.id} className="border-b">
                  <th scope="row" className="py-2 font-medium">
                    <Link href={`/products/${p.slug}`} className="underline underline-offset-4">{p.name}</Link>
                  </th>
                  <td className="py-2">{p.category.name}</td>
                  <td className="py-2 text-right">{formatPrice(p.price)}</td>
                  <td className="py-2 text-right">{p.stock_quantity}</td>
                  <td className="py-2 text-right">
                    <Button variant="outline" size="sm" onClick={() => togglePublish(p.id, p.name)}>
                      Toggle published<span className="sr-only">: {p.name}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="rounded-xl border p-4">
          <ProductForm
            categories={categories}
            onCreated={async (p) => {
              announce(`Product ${p.name} created.`);
              await load();
            }}
          />
        </div>
      </section>

      <section aria-labelledby="orders-heading" className="space-y-4">
        <h2 id="orders-heading" className="text-xl font-semibold">Orders ({orders.length})</h2>
        {orders.length === 0 ? <p>No orders yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b">
                  <th scope="col" className="py-2">Order</th>
                  <th scope="col" className="py-2">Placed</th>
                  <th scope="col" className="py-2">Customer</th>
                  <th scope="col" className="py-2">Status</th>
                  <th scope="col" className="py-2 text-right">Total</th>
                  <th scope="col" className="py-2">Update status</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.order_number} className="border-b">
                    <th scope="row" className="py-2 font-medium">{o.order_number}</th>
                    <td className="py-2">{formatDate(o.created_at)}</td>
                    <td className="py-2">{o.shipping_address.full_name}</td>
                    <td className="py-2">
                      {ORDER_STATUS_LABEL[o.status]}
                      {o.payments.some((p) => p.failure_reason?.includes("refund")) && (
                        <span className="block text-sm text-destructive">Refund required</span>
                      )}
                    </td>
                    <td className="py-2 text-right">{formatPrice(o.total)}</td>
                    <td className="py-2">
                      {NEXT_STATUSES[o.status].length ? (
                        <div className="flex flex-wrap gap-1">
                          {NEXT_STATUSES[o.status].map((s) => (
                            <Button key={s} size="sm" variant="outline" onClick={() => setStatus(o, s)}>
                              {ORDER_STATUS_LABEL[s]}<span className="sr-only"> — order {o.order_number}</span>
                            </Button>
                          ))}
                        </div>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
