"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Info,
  MapPin,
  Receipt,
  XCircle,
} from "lucide-react";
import type { OrderOutput } from "@twiggy/contracts";
import { api, apiMessage } from "@/lib/client";
import {
  cn,
  formatDateTime,
  formatTime,
  inr,
  ORDER_FLOW,
  ORDER_STATUS_LABELS,
} from "@/lib/utils";
import { Badge, Button, InlineNote, StatusPill } from "@/components/ui";

const TERMINAL = new Set(["DELIVERED", "CANCELLED"]);

export function OrderTracker({ initialOrder }: { initialOrder: OrderOutput }) {
  const [order, setOrder] = React.useState<OrderOutput>(initialOrder);
  const [cancelling, setCancelling] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Live updates over SSE while the simulated order is still moving. The
  // EventSource reconnects on its own; a slow poll is a fallback if SSE fails.
  const isTerminal = TERMINAL.has(order.status);
  React.useEffect(() => {
    if (isTerminal) return;
    const orderId = initialOrder.orderId;
    let closed = false;
    const es = new EventSource(`/api/backend/orders/${encodeURIComponent(orderId)}/events`);
    const handleOrder = (ev: MessageEvent<string>) => {
      if (closed) return;
      try {
        const next = JSON.parse(ev.data) as OrderOutput;
        if (next?.orderId !== orderId) return;
        setOrder(next);
        if (TERMINAL.has(next.status)) {
          closed = true;
          es.close();
        }
      } catch {
        // Ignore malformed events; EventSource reconnects automatically.
      }
    };
    es.addEventListener("order", handleOrder as EventListener);
    const id = setInterval(() => {
      void (async () => {
        try {
          const next = await api<OrderOutput>(`/orders/${orderId}`);
          setOrder(next);
        } catch {
          // Transient fallback failures are ignored; the next tick retries.
        }
      })();
    }, 10000);
    return () => {
      closed = true;
      clearInterval(id);
      es.removeEventListener("order", handleOrder as EventListener);
      es.close();
    };
  }, [initialOrder.orderId, isTerminal]);

  async function cancelOrder() {
    setCancelling(true);
    setError(null);
    try {
      const next = await api<OrderOutput>(`/orders/${order.orderId}/cancel`, {
        method: "POST",
        body: { reason: "Changed my mind" },
      });
      setOrder(next);
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setCancelling(false);
    }
  }

  const isCancelled = order.status === "CANCELLED";
  const currentIndex = ORDER_FLOW.indexOf(order.status as (typeof ORDER_FLOW)[number]);
  const lastEvent = order.timeline[order.timeline.length - 1];

  return (
    <div className="mx-auto w-full max-w-content px-5 py-8 md:px-8 md:py-12 lg:px-12">
      <Link href="/orders" className="inline-flex items-center gap-2 text-xs text-muted-strong transition-colors hover:text-cream">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        All orders
      </Link>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="tg-eyebrow">Order {order.publicOrderNumber}</p>
          <h1 className="mt-2 font-editorial text-4xl leading-[1.05] text-cream sm:text-5xl">{order.restaurant.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-strong">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-accent" aria-hidden />
              Placed {formatDateTime(order.placedAt)}
            </span>
            <span aria-hidden>·</span>
            <span>{order.restaurant.city}</span>
            {!TERMINAL.has(order.status) ? (
              <>
                <span aria-hidden>·</span>
                <span>ETA about {order.estimatedDeliveryMinutes} min</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <StatusPill status={order.status} />
          {order.isSimulated ? <Badge tone="neutral">Simulated demo order</Badge> : null}
        </div>
      </div>

      <InlineNote tone="neutral" className="mt-6">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <span>
          This is a simulated demo order. The kitchen and delivery steps advance automatically for the demo; no real
          restaurant or rider received it, and no payment was taken.
        </span>
      </InlineNote>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        {/* Tracking timeline */}
        <section className="tg-card p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-editorial text-2xl text-cream">
              {isCancelled ? "Order cancelled" : ORDER_STATUS_LABELS[order.status] ?? order.status}
            </h2>
            {!TERMINAL.has(order.status) ? (
              <span className="inline-flex items-center gap-2 text-[11px] text-muted">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" aria-hidden />
                Live updates
              </span>
            ) : null}
          </div>

          {isCancelled ? (
            <div className="mt-4 rounded-lg border border-danger/40 bg-danger/[0.07] p-4">
              <p className="flex items-center gap-2 text-sm text-danger">
                <XCircle className="h-4 w-4" aria-hidden />
                Cancelled {order.cancelledAt ? `at ${formatTime(order.cancelledAt)}` : ""}
              </p>
              {order.cancellationReason ? (
                <p className="mt-1 text-xs text-muted-strong">Reason: {order.cancellationReason}</p>
              ) : null}
              <p className="mt-2 text-xs text-muted">
                No money was charged for this simulated order. You can start a new order with Genie any time.
              </p>
            </div>
          ) : (
            <>
              <p className="mt-2 text-sm leading-relaxed text-muted-strong">
                {lastEvent?.message ?? order.message}
              </p>
              <ol className="mt-6 space-y-0">
                {ORDER_FLOW.map((status, i) => {
                  const reached = currentIndex >= 0 && i <= currentIndex;
                  const current = i === currentIndex;
                  const event = [...order.timeline].reverse().find((e) => e.toStatus === status);
                  return (
                    <li key={status} className="flex gap-3.5">
                      <div className="flex flex-col items-center">
                        <span
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px]",
                            reached
                              ? "border-accent bg-accent/15 text-accent"
                              : "border-border text-muted",
                            current && "ring-2 ring-accent/25",
                          )}
                          aria-hidden
                        >
                          {reached ? <Check className="h-3.5 w-3.5" /> : i + 1}
                        </span>
                        {i < ORDER_FLOW.length - 1 ? (
                          <span
                            className={cn("my-1 w-px flex-1", reached && i < currentIndex ? "bg-accent/60" : "bg-border")}
                            aria-hidden
                          />
                        ) : null}
                      </div>
                      <div className={cn("pb-6", i === ORDER_FLOW.length - 1 && "pb-0")}>
                        <p className={cn("text-sm", reached ? "text-cream" : "text-muted")}>
                          {ORDER_STATUS_LABELS[status]}
                          {current ? <span className="ml-2 text-xs text-accent">Now</span> : null}
                        </p>
                        {event ? (
                          <p className="mt-0.5 text-[11px] text-muted">{formatTime(event.createdAt)}</p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}

          {error ? (
            <InlineNote tone="danger" className="mt-4">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </InlineNote>
          ) : null}

          {order.cancellingAllowed ? (
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <Button variant="secondary" onClick={() => void cancelOrder()} disabled={cancelling}>
                {cancelling ? "Cancelling…" : "Cancel order"}
              </Button>
              <p className="text-[11px] text-muted">
                You can cancel while the order is placed or accepted. Once the kitchen starts preparing it, it can no
                longer be cancelled.
              </p>
            </div>
          ) : order.status !== "CANCELLED" && !TERMINAL.has(order.status) ? (
            <p className="mt-6 border-t border-border pt-4 text-[11px] text-muted">
              This order is being prepared and can no longer be cancelled.
            </p>
          ) : null}
        </section>

        {/* Order summary */}
        <section className="tg-card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-editorial text-2xl text-cream">
            <Receipt className="h-5 w-5 text-accent" aria-hidden />
            Order summary
          </h2>

          <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
            {order.items.map((item, i) => (
              <li key={`${item.dishId ?? item.dishName}-${i}`} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-sm">
                <div>
                  <p className="text-cream">
                    <span className="mr-1.5 text-accent">{item.quantity}×</span>
                    {item.dishName}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {inr(item.unitPrice)} each{item.allergens.length > 0 ? ` · contains ${item.allergens.join(", ")}` : ""}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums text-cream">{inr(item.lineTotal)}</span>
              </li>
            ))}
          </ul>

          <dl className="mt-4 space-y-1.5 text-sm">
            <div className="flex justify-between text-muted-strong">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">{inr(order.subtotal)}</dd>
            </div>
            <div className="flex justify-between text-muted-strong">
              <dt>Delivery fee</dt>
              <dd className="tabular-nums">{inr(order.deliveryFee)}</dd>
            </div>
            <div className="flex justify-between text-muted-strong">
              <dt>Taxes</dt>
              <dd className="tabular-nums">{inr(order.taxes)}</dd>
            </div>
            <div className="flex justify-between border-t border-border pt-2 font-editorial text-xl text-cream">
              <dt>Total</dt>
              <dd className="tabular-nums">{inr(order.total)}</dd>
            </div>
          </dl>

          <div className="mt-4 space-y-2 rounded-lg border border-border bg-white/[0.02] p-3.5 text-xs text-muted-strong">
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
              <span>
                {String(order.deliveryAddress.address ?? "")}
                {order.deliveryAddress.city ? `, ${String(order.deliveryAddress.city)}` : ""}
                {order.deliveryAddress.landmark ? ` (${String(order.deliveryAddress.landmark)})` : ""}
              </span>
            </p>
            {order.acceptedAt ? <p>Accepted at {formatTime(order.acceptedAt)}</p> : null}
            {order.deliveredAt ? <p>Delivered at {formatTime(order.deliveredAt)}</p> : null}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/genie" className="tg-btn tg-btn-secondary !py-2 text-xs">
              Order with Genie
            </Link>
            <Link href="/orders" className="tg-btn tg-btn-ghost !py-2 text-xs">
              All orders
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
