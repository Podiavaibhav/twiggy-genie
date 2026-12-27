"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Clock, ShoppingBag, Trash2 } from "lucide-react";
import type { CartOutput } from "@/lib/types";
import { api, apiMessage } from "@/lib/client";
import { inr } from "@/lib/utils";
import { Button, DietBadge, FoodImage, InlineNote, QuantityStepper } from "@/components/ui";
import { CheckoutPreview } from "./CheckoutPreview";
import { useCart } from "./CartProvider";

export function CartPanel({ onNavigate }: { onNavigate?: () => void }) {
  const { cart, loading, error, refresh, setCart } = useCart();
  const [busyItem, setBusyItem] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);

  async function changeQuantity(itemId: string, quantity: number) {
    setBusyItem(itemId);
    setActionError(null);
    try {
      const updated =
        quantity <= 0
          ? await api<CartOutput>(`/cart/items/${itemId}`, { method: "DELETE" })
          : await api<CartOutput>(`/cart/items/${itemId}`, { method: "PATCH", body: { quantity } });
      setCart(updated);
    } catch (err) {
      setActionError(apiMessage(err));
      await refresh();
    } finally {
      setBusyItem(null);
    }
  }

  async function clearAll() {
    setActionError(null);
    try {
      const updated = await api<CartOutput>("/cart", { method: "DELETE" });
      setCart(updated);
    } catch (err) {
      setActionError(apiMessage(err));
    }
  }

  if (loading && !cart) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-4 w-24 animate-pulse rounded bg-white/[0.06]" />
        <div className="h-16 animate-pulse rounded-lg bg-white/[0.05]" />
        <div className="h-16 animate-pulse rounded-lg bg-white/[0.05]" />
      </div>
    );
  }

  if (error && !cart) {
    return (
      <InlineNote tone="danger">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">
          {error}{" "}
          <button type="button" className="tg-link" onClick={() => void refresh()}>
            Retry
          </button>
        </span>
      </InlineNote>
    );
  }

  if (!cart || cart.isEmpty) {
    return (
      <div className="flex flex-col items-center px-3 py-10 text-center">
        <ShoppingBag className="mb-3 h-7 w-7 text-accent/70" aria-hidden />
        <p className="font-editorial text-lg text-cream">Your cart is empty</p>
        <p className="mt-1.5 max-w-[230px] text-xs leading-relaxed text-muted">
          Ask Genie to find something, or browse restaurants to add a dish.
        </p>
        <Link
          href="/order"
          onClick={onNavigate}
          className="tg-btn tg-btn-secondary mt-4 text-xs"
        >
          Browse kitchens
        </Link>
      </div>
    );
  }

  const overBudget = cart.total > cart.budget;

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="tg-eyebrow">Your cart</p>
          <button
            type="button"
            onClick={() => void clearAll()}
            className="text-[11px] text-muted underline-offset-2 hover:text-danger hover:underline"
          >
            Clear cart
          </button>
        </div>
        <p className="mt-1 font-editorial text-base text-cream">{cart.restaurant?.name}</p>
        <p className="text-[11px] text-muted">{cart.restaurant?.city}</p>
      </div>

      <ul className="space-y-2.5">
        {cart.items.map((item) => (
          <li key={item.itemId} className="rounded-lg border border-border bg-black/20 p-2.5">
            <div className="flex gap-3">
              <FoodImage src={item.imageUrl} alt={item.name} className="h-14 w-14 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-sm text-cream" title={item.name}>
                    {item.name}
                  </p>
                  <button
                    type="button"
                    onClick={() => void changeQuantity(item.itemId, 0)}
                    disabled={busyItem === item.itemId}
                    className="shrink-0 rounded p-1 text-muted transition-colors hover:text-danger disabled:opacity-40"
                    aria-label={`Remove ${item.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                  <DietBadge diet={item.diet} />
                  <span>{inr(item.unitPrice)} each</span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <QuantityStepper
                    quantity={item.quantity}
                    onChange={(q) => void changeQuantity(item.itemId, q)}
                    disabled={busyItem === item.itemId}
                    label={`Quantity for ${item.name}`}
                    min={1}
                  />
                  <span className="text-sm tabular-nums text-cream">{inr(item.lineTotal)}</span>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {actionError ? (
        <InlineNote tone="danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{actionError}</span>
        </InlineNote>
      ) : null}

      {!cart.safety.dietValid || !cart.safety.allergensValid || !cart.safety.restaurantOpen ? (
        <InlineNote tone="danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <ul className="space-y-1">
            {cart.safety.issues.map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
        </InlineNote>
      ) : null}

      {overBudget ? (
        <InlineNote tone="warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            This total is {inr(cart.total - cart.budget)} above your {inr(cart.budget)} default budget. You can still
            review it and choose whether to proceed for this order.
          </span>
        </InlineNote>
      ) : null}

      <dl className="space-y-1 border-t border-border pt-3 text-xs">
        <div className="flex justify-between text-muted-strong">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{inr(cart.subtotal)}</dd>
        </div>
        <div className="flex justify-between text-muted-strong">
          <dt>Delivery fee</dt>
          <dd className="tabular-nums">{inr(cart.deliveryFee)}</dd>
        </div>
        <div className="flex justify-between text-muted-strong">
          <dt>Taxes</dt>
          <dd className="tabular-nums">{inr(cart.taxes)}</dd>
        </div>
        <div className="flex justify-between pt-1 font-editorial text-lg text-cream">
          <dt>Total</dt>
          <dd className="tabular-nums">{inr(cart.total)}</dd>
        </div>
        {cart.etaMinutes !== null ? (
          <p className="flex items-center gap-1.5 pt-1 text-[11px] text-muted">
            <Clock className="h-3.5 w-3.5 text-accent" aria-hidden />
            Estimated delivery in about {cart.etaMinutes} min
            {cart.etaBreakdown?.isEstimate ? " (estimate)" : ""}
          </p>
        ) : null}
      </dl>

      <Button className="w-full" onClick={() => setCheckoutOpen(true)}>
        Review order
      </Button>
      <p className="text-center text-[11px] leading-relaxed text-muted">
        You will see a full preview and confirm before anything is placed.
      </p>

      <CheckoutPreview
        open={checkoutOpen}
        onOpenChange={(next) => {
          setCheckoutOpen(next);
          if (!next) onNavigate?.();
        }}
      />
    </div>
  );
}
