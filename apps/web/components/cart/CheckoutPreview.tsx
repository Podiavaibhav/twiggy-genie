"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Clock, MapPin, ShieldCheck } from "lucide-react";
import type { OrderOutput, PreviewOutput } from "@/lib/types";
import { api, ApiError, apiMessage } from "@/lib/client";
import { inr } from "@/lib/utils";
import { Button, ChecklistItem, InlineNote } from "@/components/ui";
import { Modal } from "@/components/overlays";
import { useCart } from "./CartProvider";

export function CheckoutPreview({
  open,
  onOpenChange,
  initialPreview,
  onPlaced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPreview?: PreviewOutput | null;
  onPlaced?: (order: OrderOutput) => void;
}) {
  const router = useRouter();
  const { refresh } = useCart();
  const [preview, setPreview] = React.useState<PreviewOutput | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [budgetExceeded, setBudgetExceeded] = React.useState<{ total: number; budget: number; overBy: number; message: string } | null>(null);
  const [highValueChecked, setHighValueChecked] = React.useState(false);
  const [placing, setPlacing] = React.useState(false);
  const [placingError, setPlacingError] = React.useState<string | null>(null);
  const [stale, setStale] = React.useState(false);

  const loadPreview = React.useCallback(async (acknowledgeOverride: boolean) => {
    setLoading(true);
    setError(null);
    setPlacingError(null);
    setStale(false);
    try {
      const next = await api<PreviewOutput>("/orders/preview", {
        method: "POST",
        body: acknowledgeOverride ? { acknowledgeBudgetOverride: true } : {},
      });
      setPreview(next);
      setBudgetExceeded(null);
      setHighValueChecked(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === "BUDGET_EXCEEDED") {
        const d = err.details ?? {};
        setPreview(null);
        setBudgetExceeded({
          total: Number(d.total ?? 0),
          budget: Number(d.budget ?? 0),
          overBy: Number(d.overBy ?? 0),
          message: err.message,
        });
      } else {
        setPreview(null);
        setError(apiMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const initialId = initialPreview?.confirmationId;
  React.useEffect(() => {
    if (!open) return;
    setHighValueChecked(false);
    setPlacingError(null);
    setStale(false);
    if (initialPreview) {
      setPreview(initialPreview);
      setError(null);
      setBudgetExceeded(null);
      setLoading(false);
    } else {
      setPreview(null);
      void loadPreview(false);
    }
    // Only react to opening or a new incoming preview confirmation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialId]);

  async function handlePlace() {
    if (!preview) return;
    setPlacing(true);
    setPlacingError(null);
    try {
      const order = await api<OrderOutput>("/orders/place", {
        method: "POST",
        body: {
          confirmationId: preview.confirmationId,
          ...(preview.requiresHighValueAcknowledgement ? { highValueAcknowledged: highValueChecked } : {}),
        },
      });
      await refresh();
      onOpenChange(false);
      onPlaced?.(order);
      router.push(`/orders/${order.orderId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (["CONFIRMATION_EXPIRED", "CART_CHANGED", "CONFIRMATION_INVALID"].includes(err.code)) {
          setStale(true);
          setPlacingError("This preview is out of date. Refresh the preview to continue.");
        } else if (err.code === "PROFILE_CHANGED") {
          setStale(true);
          setPlacingError("Your profile changed after this preview. Refresh it to continue.");
        } else if (err.code === "BUDGET_EXCEEDED") {
          const d = err.details ?? {};
          setPreview(null);
          setBudgetExceeded({
            total: Number(d.total ?? 0),
            budget: Number(d.budget ?? 0),
            overBy: Number(d.total ?? 0) - Number(d.budget ?? 0),
            message: err.message,
          });
        } else if (err.code === "HIGH_VALUE_ACK_REQUIRED") {
          setPlacingError("Tick the high-value acknowledgement box before confirming.");
        } else {
          setPlacingError(apiMessage(err));
        }
      } else {
        setPlacingError(apiMessage(err));
      }
    } finally {
      setPlacing(false);
    }
  }

  const needsHighValue = preview?.requiresHighValueAcknowledgement ?? false;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Review your order"
      description="Check every detail. Nothing is placed until you confirm."
      className="max-w-xl"
    >
      {loading ? (
        <div className="space-y-3 py-6 text-center text-sm text-muted" role="status">
          <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-hidden />
          Preparing your order preview…
        </div>
      ) : null}

      {error && !loading ? (
        <div className="space-y-4">
          <InlineNote tone="danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </InlineNote>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button onClick={() => void (initialPreview ? loadPreview(false) : loadPreview(false))}>Try again</Button>
          </div>
        </div>
      ) : null}

      {budgetExceeded && !loading ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-warning/40 bg-warning/[0.07] p-4">
            <p className="font-editorial text-lg text-cream">This order is above your default budget</p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-strong">
              Total {inr(budgetExceeded.total)} is {inr(budgetExceeded.overBy)} above your {inr(budgetExceeded.budget)} budget.
              You can go back and edit your cart, or approve this one order above budget.
            </p>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Go back and edit
            </Button>
            <Button onClick={() => void loadPreview(true)} disabled={loading}>
              Continue above budget for this order
            </Button>
          </div>
        </div>
      ) : null}

      {preview && !loading && !budgetExceeded ? (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="tg-eyebrow">From</p>
              <p className="mt-1 font-editorial text-lg text-cream">{preview.restaurant.name}</p>
              <p className="text-xs text-muted">{preview.restaurant.city}</p>
            </div>
            <div className="text-right text-xs text-muted-strong">
              <p className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-accent" aria-hidden />
                ETA {preview.etaMinutes} min{preview.etaBreakdown.isEstimate ? " (estimate)" : ""}
              </p>
              <p className="mt-1 inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden />
                {preview.deliveryAddress.address}, {preview.deliveryAddress.city}
              </p>
            </div>
          </div>

          <ul className="divide-y divide-border rounded-lg border border-border">
            {preview.items.map((item) => (
              <li key={item.dishId} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-sm">
                <div>
                  <p className="text-cream">
                    <span className="mr-1.5 text-accent">{item.quantity}×</span>
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {inr(item.unitPrice)} each{item.allergens.length > 0 ? ` · contains ${item.allergens.join(", ")}` : ""}
                  </p>
                </div>
                <span className="tabular-nums text-cream">{inr(item.lineTotal)}</span>
              </li>
            ))}
          </ul>

          <dl className="space-y-1.5 text-sm">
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
            <div className="mt-1 flex justify-between border-t border-border pt-2 font-editorial text-lg text-cream">
              <dt>Total</dt>
              <dd className="tabular-nums">{inr(preview.total)}</dd>
            </div>
          </dl>

          <div className="rounded-lg border border-border bg-white/[0.02] p-3.5">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-cream">
              <ShieldCheck className="h-4 w-4 text-success" aria-hidden />
              Safety checks
            </p>
            <ul className="space-y-1.5">
              <ChecklistItem ok={preview.safety.dietValid}>Matches your diet</ChecklistItem>
              <ChecklistItem ok={preview.safety.allergensValid}>Free of your listed allergens</ChecklistItem>
              <ChecklistItem ok={preview.safety.restaurantOpen}>Restaurant is open and delivers to you</ChecklistItem>
              <ChecklistItem ok={preview.safety.budgetValid}>
                {preview.safety.budgetValid
                  ? `Within your budget${preview.budget !== null ? ` of ${inr(preview.budget)}` : ""}`
                  : `Above your default budget${preview.budget !== null ? ` of ${inr(preview.budget)}` : ""} — approved for this order`}
              </ChecklistItem>
            </ul>
          </div>

          {needsHighValue ? (
            <div className="rounded-lg border border-warning/50 bg-warning/[0.08] p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-warning">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                High-value order (above {inr(preview.highValueThreshold)})
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-strong">
                This total is {inr(preview.total)}. Please confirm you explicitly acknowledge this high-value order.
              </p>
              <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs text-cream">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[#b9803a]"
                  checked={highValueChecked}
                  onChange={(e) => setHighValueChecked(e.target.checked)}
                />
                <span>I acknowledge this high-value order of {inr(preview.total)}.</span>
              </label>
            </div>
          ) : null}

          {placingError ? (
            <InlineNote tone="danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span className="flex-1">
                {placingError}
                {stale ? (
                  <button
                    type="button"
                    className="tg-link ml-2 font-medium"
                    onClick={() => void loadPreview(false)}
                  >
                    Refresh preview
                  </button>
                ) : null}
              </span>
            </InlineNote>
          ) : null}

          <p className="text-[11px] leading-relaxed text-muted">
            This is a simulated demo order. No real restaurant or delivery partner receives it. Confirmation expires at{" "}
            {new Date(preview.expiresAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}.
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={placing}>
              Go back and edit
            </Button>
            <Button onClick={() => void handlePlace()} disabled={placing || (needsHighValue && !highValueChecked)}>
              {placing ? "Placing order…" : "Confirm & place order"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
