"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Users,
} from "lucide-react";
import type {
  CartOutput,
  GroupOrderOutput,
  OrderOutput,
  PreviewOutput,
  RecommendationItem,
} from "@/lib/types";
import { formatTime, inr } from "@/lib/utils";
import {
  Badge,
  Button,
  ChecklistItem,
  DietBadge,
  InlineNote,
  SpiceMeter,
  StatusPill,
} from "@/components/ui";
import { CheckoutPreview } from "@/components/cart/CheckoutPreview";

/* ------------------------------------------------------------------ */
/* Recommendations                                                     */
/* ------------------------------------------------------------------ */

export function RecommendationCard({
  data,
  onSend,
  disabled,
}: {
  data: { recommendations?: RecommendationItem[]; appliedConstraints?: Record<string, unknown> };
  onSend: (message: string) => void;
  disabled?: boolean;
}) {
  const recs = data.recommendations ?? [];
  const constraints = data.appliedConstraints as
    | { city?: string; diet?: string; excludedAllergens?: string[]; maxTotalBudget?: number | null; maxEtaMinutes?: number | null }
    | undefined;

  return (
    <div className="tg-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <p className="tg-eyebrow">
          {recs.length} safe match{recs.length === 1 ? "" : "es"}
        </p>
        {constraints ? (
          <p className="text-[11px] text-muted">
            {[
              constraints.city,
              constraints.diet,
              constraints.excludedAllergens && constraints.excludedAllergens.length > 0
                ? `no ${constraints.excludedAllergens.join(", ")}`
                : null,
              constraints.maxTotalBudget ? `under ${inr(constraints.maxTotalBudget)}` : null,
              constraints.maxEtaMinutes ? `≤ ${constraints.maxEtaMinutes} min` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </div>
      <ol className="divide-y divide-border">
        {recs.map((rec, i) => (
          <li key={rec.dishId} className="p-4">
            <div className="flex gap-3">
              <span className="mt-0.5 w-5 shrink-0 font-editorial text-lg tabular-nums text-accent" aria-hidden>
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <div>
                    <h3 className="font-editorial text-lg leading-snug text-cream">{rec.name}</h3>
                    <p className="mt-0.5 text-xs text-muted-strong">
                      {rec.restaurantName} · <span className="text-cream/80">{rec.rating.toFixed(1)} ★</span> ·{" "}
                      {rec.spiceLevel > 0 ? <SpiceMeter level={rec.spiceLevel} showLabel={false} /> : "Not spicy"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-editorial text-lg text-cream">{inr(rec.price)}</p>
                    <p className="text-[10.5px] text-muted">+ {inr(rec.deliveryFee)} delivery</p>
                  </div>
                </div>

                {rec.why.length > 0 ? (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {rec.why.slice(0, 5).map((w) => (
                      <li key={w}>
                        <Badge tone="neutral" className="!text-[10.5px]">
                          {w}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted">
                    <DietBadge diet={rec.diet} />
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-accent" aria-hidden />
                      {rec.etaMinutes} min
                    </span>
                    <span>
                      {rec.allergens.length > 0 ? `Contains: ${rec.allergens.join(", ")}` : "No listed allergens"}
                    </span>
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    onClick={() => onSend(`Add ${rec.name}`)}
                    aria-label={`Add ${rec.name} from ${rec.restaurantName} to cart`}
                  >
                    Add to cart
                  </Button>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted">
        Tap a dish, or say &ldquo;add the first one&rdquo;. Nothing is added without your say-so.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Clarification                                                       */
/* ------------------------------------------------------------------ */

export function ClarificationCard({
  data,
  onSend,
  disabled,
}: {
  data: { question?: string; suggestions?: string[]; noSafeMatch?: boolean };
  onSend: (message: string) => void;
  disabled?: boolean;
}) {
  const noSafe = data.noSafeMatch === true;
  return (
    <div
      className={
        noSafe
          ? "rounded-lg border border-warning/40 bg-warning/[0.06] p-4"
          : "rounded-lg border border-accent/40 bg-accent/[0.05] p-4"
      }
    >
      <p className="flex items-center gap-2 text-xs font-medium text-muted-strong">
        {noSafe ? (
          <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden />
        ) : (
          <HelpCircle className="h-3.5 w-3.5 text-accent" aria-hidden />
        )}
        {noSafe ? "No safe match" : "One quick question"}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-cream/90">{data.question}</p>
      {Array.isArray(data.suggestions) && data.suggestions.length > 0 ? (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {data.suggestions.map((s) => (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => onSend(s)}
              className="rounded-full border border-border bg-black/25 px-3.5 py-1.5 text-left text-xs text-cream transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
      {noSafe ? (
        <Link href="/profile" className="tg-link mt-3 inline-block text-xs">
          Adjust your preferences in profile
        </Link>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cart summary (inside chat)                                          */
/* ------------------------------------------------------------------ */

export function CartSummaryCard({ data }: { data: { cart?: CartOutput } }) {
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);
  const cart = data.cart;
  if (!cart || cart.isEmpty) return null;
  const overBudget = cart.total > cart.budget;

  return (
    <div className="tg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="tg-eyebrow flex items-center gap-2">
          <ShoppingBag className="h-3.5 w-3.5 text-accent" aria-hidden />
          Cart · {cart.restaurant?.name}
        </p>
        <span className="text-xs text-muted">{cart.items.reduce((n, i) => n + i.quantity, 0)} items</span>
      </div>
      <ul className="mt-3 space-y-1.5">
        {cart.items.map((item) => (
          <li key={item.itemId} className="flex items-start justify-between gap-3 text-sm">
            <span className="min-w-0 text-cream/90">
              <span className="mr-1.5 text-accent">{item.quantity}×</span>
              {item.name}
            </span>
            <span className="shrink-0 tabular-nums text-cream">{inr(item.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 font-editorial text-lg text-cream">
        <span>Total</span>
        <span className="tabular-nums">{inr(cart.total)}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted">
        Includes {inr(cart.deliveryFee)} delivery and {inr(cart.taxes)} taxes
        {cart.etaMinutes !== null ? ` · about ${cart.etaMinutes} min` : ""}
      </p>
      {overBudget ? (
        <InlineNote tone="warning" className="mt-3">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            {inr(cart.total - cart.budget)} above your {inr(cart.budget)} default budget. We will ask before placing it.
          </span>
        </InlineNote>
      ) : null}
      <div className="mt-3.5">
        <Button size="sm" onClick={() => setCheckoutOpen(true)}>
          Review order
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      <CheckoutPreview open={checkoutOpen} onOpenChange={setCheckoutOpen} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Preview (inside chat)                                               */
/* ------------------------------------------------------------------ */

export function CartPreviewCard({ data }: { data: PreviewOutput }) {
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);
  const preview = data;
  const needsHighValue = preview.requiresHighValueAcknowledgement;

  return (
    <div className="tg-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <p className="tg-eyebrow flex items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden />
          Order preview · not placed yet
        </p>
        <span className="text-[11px] text-muted">Expires {formatTime(preview.expiresAt)}</span>
      </div>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-editorial text-lg text-cream">{preview.restaurant.name}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-accent" aria-hidden />
                {preview.deliveryAddress.address}, {preview.deliveryAddress.city}
              </span>
            </p>
          </div>
          <p className="inline-flex items-center gap-1 text-xs text-muted-strong">
            <Clock className="h-3.5 w-3.5 text-accent" aria-hidden />
            ETA {preview.etaMinutes} min
          </p>
        </div>

        <ul className="space-y-1.5 rounded-lg border border-border bg-black/20 p-3">
          {preview.items.map((item) => (
            <li key={item.dishId} className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0 text-cream/90">
                <span className="mr-1.5 text-accent">{item.quantity}×</span>
                {item.name}
              </span>
              <span className="shrink-0 tabular-nums text-cream">{inr(item.lineTotal)}</span>
            </li>
          ))}
        </ul>

        <dl className="space-y-1 text-xs">
          <div className="flex justify-between text-muted-strong">
            <dt>Subtotal</dt>
            <dd className="tabular-nums">{inr(preview.subtotal)}</dd>
          </div>
          <div className="flex justify-between text-muted-strong">
            <dt>Delivery fee</dt>
            <dd className="tabular-nums">{inr(preview.deliveryFee)}</dd>
          </div>
          <div className="flex justify-between text-muted-strong">
            <dt>Taxes</dt>
            <dd className="tabular-nums">{inr(preview.taxes)}</dd>
          </div>
          <div className="flex justify-between pt-1 font-editorial text-lg text-cream">
            <dt>Total</dt>
            <dd className="tabular-nums">{inr(preview.total)}</dd>
          </div>
        </dl>

        <ul className="space-y-1.5 rounded-lg border border-border p-3">
          <ChecklistItem ok={preview.safety.dietValid}>Matches your diet</ChecklistItem>
          <ChecklistItem ok={preview.safety.allergensValid}>Free of your listed allergens</ChecklistItem>
          <ChecklistItem ok={preview.safety.restaurantOpen}>Restaurant open and delivers to you</ChecklistItem>
          <ChecklistItem ok={preview.safety.budgetValid}>
            {preview.safety.budgetValid
              ? `Within your budget${preview.budget !== null ? ` of ${inr(preview.budget)}` : ""}`
              : `Above your default budget${preview.budget !== null ? ` of ${inr(preview.budget)}` : ""} — approved for this order`}
          </ChecklistItem>
        </ul>

        {needsHighValue ? (
          <div className="rounded-lg border border-warning/50 bg-warning/[0.07] p-3.5">
            <p className="flex items-center gap-2 text-xs font-medium text-warning">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              High-value order — above {inr(preview.highValueThreshold)}
            </p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-strong">
              In chat, a single{" "}
              <span className="text-cream">&ldquo;yes&rdquo;</span> confirms this high-value order and places it.
              Using the checkout button instead? Tick the high-value box there.
            </p>
          </div>
        ) : null}

        <p className="text-[11px] leading-relaxed text-muted">
          Nothing has been ordered yet. This preview is tied to your cart and profile and can be used only once.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setCheckoutOpen(true)}>
            Confirm &amp; place order
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <span className="text-[11px] text-muted">or reply &ldquo;yes, place the order&rdquo; in chat</span>
        </div>
      </div>
      <CheckoutPreview open={checkoutOpen} onOpenChange={setCheckoutOpen} initialPreview={preview} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Order success                                                       */
/* ------------------------------------------------------------------ */

export function OrderSuccessCard({ data }: { data: { order?: OrderOutput; live?: boolean } }) {
  const order = data.order;
  if (!order) return null;
  const isLive = data.live === true && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  return (
    <div className="tg-card overflow-hidden border-success/30">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-success/[0.06] px-4 py-3">
        <p className="flex items-center gap-2 font-editorial text-lg text-cream">
          <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />
          Order placed
        </p>
        <span className="inline-flex items-center gap-2">
          {isLive ? (
            <span className="inline-flex items-center gap-1 text-[10.5px] text-success">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" aria-hidden />
              Live
            </span>
          ) : null}
          <StatusPill status={order.status} />
        </span>
      </div>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-editorial text-lg text-cream">{order.restaurant.name}</p>
            <p className="text-xs text-muted-strong">
              Order <span className="text-cream">{order.publicOrderNumber}</span> · {order.restaurant.city}
            </p>
          </div>
          <div className="text-right">
            <p className="font-editorial text-xl text-cream">{inr(order.total)}</p>
            <p className="text-[11px] text-muted">ETA about {order.estimatedDeliveryMinutes} min</p>
          </div>
        </div>
        <ul className="space-y-1 rounded-lg border border-border bg-black/20 p-3">
          {order.items.map((item, i) => (
            <li key={`${item.dishId ?? item.dishName}-${i}`} className="flex justify-between gap-3 text-sm">
              <span className="text-cream/90">
                <span className="mr-1.5 text-accent">{item.quantity}×</span>
                {item.dishName}
              </span>
              <span className="tabular-nums text-cream">{inr(item.lineTotal)}</span>
            </li>
          ))}
        </ul>
        {isLive && order.message ? (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-strong">
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-success" aria-hidden />
            {order.message}
          </p>
        ) : null}
        <div className="rounded-lg border border-border px-3 py-2 text-[11.5px] leading-relaxed text-muted-strong">
          Delivery to {String(order.deliveryAddress.address ?? "")}
          {order.deliveryAddress.city ? `, ${String(order.deliveryAddress.city)}` : ""}. This is a simulated demo order —
          no real restaurant received it.
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/orders/${order.orderId}`} className="tg-btn tg-btn-primary !py-2 text-xs">
            Track order
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
          <Link href="/orders" className="tg-btn tg-btn-secondary !py-2 text-xs">
            All orders
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Group order                                                         */
/* ------------------------------------------------------------------ */

export function GroupOrderCard({ data }: { data: { group?: GroupOrderOutput } }) {
  const group = data.group;
  const [copied, setCopied] = React.useState(false);
  if (!group) return null;

  async function copyLink() {
    if (!group) return;
    try {
      await navigator.clipboard.writeText(group.shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked; the link stays visible to copy manually.
    }
  }

  return (
    <div className="tg-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <p className="tg-eyebrow flex items-center gap-2">
          <Users className="h-3.5 w-3.5 text-accent" aria-hidden />
          Group order · {group.code}
        </p>
        <span
          className={
            group.status === "OPEN"
              ? "rounded-md border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] text-accent"
              : "rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-strong"
          }
        >
          {group.status === "OPEN" ? "Open" : group.status === "PLACED" ? "Placed" : "Closed"}
        </span>
      </div>
      <div className="p-4">
        <p className="font-editorial text-lg text-cream">{group.restaurant.name}</p>
        <p className="mt-0.5 text-xs text-muted-strong">
          {group.memberCount > 0
            ? `${group.memberCount} friend${group.memberCount === 1 ? "" : "s"} · ${group.itemCount} item${group.itemCount === 1 ? "" : "s"} · ${inr(group.total)}`
            : "Share this link so friends can add dishes from their phones. The host places one combined order."}
        </p>
        {group.status === "PLACED" && group.order ? (
          <p className="mt-2 text-xs text-success">
            Placed as {group.order.publicOrderNumber} · {inr(group.order.total)}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-black/30 px-3 py-2 font-mono text-[11px] text-muted-strong">
            {group.shareUrl}
          </code>
          <button type="button" onClick={() => void copyLink()} className="tg-btn tg-btn-secondary !py-2 text-xs">
            {copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            {copied ? "Copied" : "Copy link"}
          </button>
          <a href={group.shareUrl} target="_blank" rel="noopener noreferrer" className="tg-btn tg-btn-primary !py-2 text-xs">
            Open group page
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
          <Clock className="h-3.5 w-3.5" aria-hidden />
          Open for 24 hours · ends {formatTime(group.expiresAt)}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Order status                                                        */
/* ------------------------------------------------------------------ */

export function OrderStatusCard({ data }: { data: { order?: OrderOutput; live?: boolean } }) {
  const order = data.order;
  if (!order) return null;
  const isLive = data.live === true && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  return (
    <div className="tg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="tg-eyebrow">Order {order.publicOrderNumber}</p>
        <span className="inline-flex items-center gap-2">
          {isLive ? (
            <span className="inline-flex items-center gap-1 text-[10.5px] text-success">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" aria-hidden />
              Live
            </span>
          ) : null}
          <StatusPill status={order.status} />
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-editorial text-lg text-cream">{order.restaurant.name}</p>
          <p className="mt-0.5 text-xs text-muted-strong">
            {order.items.map((i) => `${i.quantity} × ${i.dishName}`).join(", ")}
          </p>
        </div>
        <p className="font-editorial text-lg text-cream">{inr(order.total)}</p>
      </div>
      {order.message ? <p className="mt-2 text-[11px] text-muted-strong">{order.message}</p> : null}
      <p className="mt-1 text-[11px] text-muted">Simulated demo order</p>
      <Link href={`/orders/${order.orderId}`} className="tg-link mt-3 inline-flex items-center gap-1.5 text-xs">
        View order details <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </div>
  );
}
