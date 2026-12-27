"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  Flame,
  Minus,
  Plus,
  ShieldCheck,
  Star,
  UtensilsCrossed,
} from "lucide-react";
import {
  allergenLabel,
  cn,
  DISH_DIET_LABELS,
  ORDER_STATUS_LABELS,
  spiceLabel,
} from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button
      className={cn(
        "tg-btn",
        variant === "primary" && "tg-btn-primary",
        variant === "secondary" && "tg-btn-secondary",
        variant === "ghost" && "tg-btn-ghost",
        variant === "danger" && "border-danger/50 text-danger hover:bg-danger/10",
        size === "sm" && "px-3 py-1.5 text-xs",
        size === "lg" && "px-6 py-3.5 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-5",
        tone === "neutral" && "border-border text-muted-strong",
        tone === "accent" && "border-accent/50 bg-accent/10 text-accent",
        tone === "success" && "border-success/50 bg-success/10 text-success",
        tone === "warning" && "border-warning/50 bg-warning/10 text-warning",
        tone === "danger" && "border-danger/50 bg-danger/10 text-danger",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function DietBadge({ diet, className }: { diet: string; className?: string }) {
  const label = DISH_DIET_LABELS[diet] ?? diet;
  const dot =
    diet === "veg" ? "bg-[#7d9b75]" : diet === "eggetarian" ? "bg-[#d4a45f]" : "bg-[#c97868]";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-strong", className)}>
      <span className={cn("h-2 w-2 rounded-[2px]", dot)} aria-hidden />
      {label}
    </span>
  );
}

export function SpiceMeter({ level, showLabel = true }: { level: number; showLabel?: boolean }) {
  const count = Math.max(0, Math.min(5, level));
  if (count === 0) {
    return <span className="text-[11px] text-muted">Not spicy</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-strong" title={`Spice level ${count} of 5`}>
      <span className="flex items-center gap-0.5" aria-hidden>
        {Array.from({ length: 5 }).map((_, i) => (
          <Flame
            key={i}
            className={cn("h-3 w-3", i < count ? "text-accent" : "text-border")}
            strokeWidth={1.75}
          />
        ))}
      </span>
      {showLabel ? <span className="ml-1">{spiceLabel(count)}</span> : null}
    </span>
  );
}

export function AllergenDisclosure({
  allergens,
  mayContain,
  className,
}: {
  allergens: string[];
  mayContain?: string[];
  className?: string;
}) {
  const hasAllergens = allergens.length > 0;
  const hasMayContain = (mayContain ?? []).length > 0;
  return (
    <div className={cn("space-y-0.5 text-[11.5px] leading-relaxed text-muted-strong", className)}>
      {hasAllergens ? (
        <p className="flex items-start gap-1.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
          <span>Contains: {allergens.map(allergenLabel).join(", ")}</span>
        </p>
      ) : (
        <p className="flex items-start gap-1.5">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
          <span>No listed allergens</span>
        </p>
      )}
      {hasMayContain ? <p>May contain traces of: {(mayContain ?? []).map(allergenLabel).join(", ")}</p> : null}
    </div>
  );
}

export function Rating({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs text-cream", className)}>
      <Star className="h-3.5 w-3.5 fill-accent text-accent" aria-hidden />
      {value.toFixed(1)}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone =
    status === "DELIVERED"
      ? "success"
      : status === "CANCELLED"
        ? "danger"
        : status === "OUT_FOR_DELIVERY" || status === "PREPARING"
          ? "accent"
          : "warning";
  return (
    <Badge tone={tone}>
      {ORDER_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

export function FoodImage({
  src,
  alt,
  className,
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = React.useState(false);
  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={cn(
          "flex items-center justify-center bg-soft",
          className,
        )}
      >
        <UtensilsCrossed className="h-8 w-8 text-muted" aria-hidden />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("bg-soft object-cover", className)}
    />
  );
}

export function QuantityStepper({
  quantity,
  onChange,
  min = 1,
  max = 20,
  disabled,
  label = "Quantity",
}: {
  quantity: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div
      className="inline-flex items-center rounded-sm border border-border bg-black/30"
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        className="p-2 text-muted-strong transition-colors hover:text-cream disabled:opacity-40"
        onClick={() => onChange(quantity - 1)}
        disabled={disabled || quantity <= min}
        aria-label="Decrease quantity"
      >
        <Minus className="h-3.5 w-3.5" aria-hidden />
      </button>
      <span className="min-w-7 text-center text-xs font-medium tabular-nums" aria-live="polite">
        {quantity}
      </span>
      <button
        type="button"
        className="p-2 text-muted-strong transition-colors hover:text-cream disabled:opacity-40"
        onClick={() => onChange(quantity + 1)}
        disabled={disabled || quantity >= max}
        aria-label="Increase quantity"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

export function InlineNote({
  tone = "neutral",
  children,
  className,
}: {
  tone?: "neutral" | "warning" | "danger" | "success";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs leading-relaxed",
        tone === "neutral" && "border-border bg-white/[0.02] text-muted-strong",
        tone === "warning" && "border-warning/40 bg-warning/[0.07] text-warning",
        tone === "danger" && "border-danger/40 bg-danger/[0.07] text-danger",
        tone === "success" && "border-success/40 bg-success/[0.07] text-success",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function ChecklistItem({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      {ok ? (
        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
      ) : (
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden />
      )}
      <span className={ok ? "text-muted-strong" : "text-danger"}>{children}</span>
    </li>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="tg-card flex flex-col items-center px-6 py-12 text-center">
      {icon ? <div className="mb-4 text-accent">{icon}</div> : null}
      <h3 className="font-editorial text-xl text-cream">{title}</h3>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-white/[0.06]", className)} aria-hidden />;
}
