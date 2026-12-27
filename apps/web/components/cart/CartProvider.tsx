"use client";

import * as React from "react";
import type { CartOutput } from "@/lib/types";
import { api, apiMessage } from "@/lib/client";

interface CartContextValue {
  cart: CartOutput | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<CartOutput | null>;
  setCart: (cart: CartOutput) => void;
  itemCount: number;
  cartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
}

const CartContext = React.createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCartState] = React.useState<CartOutput | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [cartOpen, setCartOpen] = React.useState(false);

  const refresh = React.useCallback(async (): Promise<CartOutput | null> => {
    try {
      setError(null);
      const data = await api<CartOutput>("/cart");
      setCartState(data);
      return data;
    } catch (err) {
      setError(apiMessage(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const setCart = React.useCallback((next: CartOutput) => {
    setCartState(next);
    setError(null);
  }, []);

  const value = React.useMemo<CartContextValue>(
    () => ({
      cart,
      loading,
      error,
      refresh,
      setCart,
      itemCount: cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
      cartOpen,
      openCart: () => setCartOpen(true),
      closeCart: () => setCartOpen(false),
    }),
    [cart, loading, error, refresh, setCart, cartOpen],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = React.useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
