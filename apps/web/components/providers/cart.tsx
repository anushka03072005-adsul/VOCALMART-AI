"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { Cart } from "@/lib/types";

import { useAuth } from "./auth";

interface Ctx {
  cart: Cart | null;
  refresh: () => Promise<void>;
  addItem: (productId: number, quantity?: number) => Promise<Cart>;
  updateItem: (productId: number, quantity: number) => Promise<Cart>;
  removeItem: (productId: number) => Promise<Cart>;
}

const CartContext = createContext<Ctx | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);

  const refresh = useCallback(async () => {
    if (!user) {
      setCart(null);
      return;
    }
    setCart(await api<Cart>("/cart"));
  }, [user]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load cart when the user changes
    void refresh().catch(() => setCart(null));
  }, [refresh]);

  const run = useCallback(async (p: Promise<Cart>) => {
    const next = await p;
    setCart(next);
    return next;
  }, []);

  const value: Ctx = {
    cart,
    refresh,
    addItem: (productId, quantity = 1) =>
      run(api<Cart>("/cart/items", { body: { product_id: productId, quantity } })),
    updateItem: (productId, quantity) =>
      run(api<Cart>(`/cart/items/${productId}`, { method: "PATCH", body: { quantity } })),
    removeItem: (productId) => run(api<Cart>(`/cart/items/${productId}`, { method: "DELETE" })),
  };

  return <CartContext value={value}>{children}</CartContext>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
