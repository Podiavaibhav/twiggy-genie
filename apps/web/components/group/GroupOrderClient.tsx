"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
} from "lucide-react";
import type { GroupOrderView, PreviewOutput } from "@/lib/types";
import { ApiError, api, apiMessage } from "@/lib/client";
import { cn, formatTime, inr } from "@/lib/utils";

const NAME_KEY = "twiggy-group-name";

export function GroupOrderClient({ code }: { code: string }) {
  const [view, setView] = React.useState<GroupOrderView | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [memberName, setMemberName] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("All");
  const [busyDishId, setBusyDishId] = React.useState<string | null>(null);
  const [itemBusyId, setItemBusyId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [preview, setPreview] = React.useState<PreviewOutput | null>(null);
  const [checkoutBusy, setCheckoutBusy] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [checkoutError, setCheckoutError] = React.useState<string | null>(null);
  const [needsBudgetOverride, setNeedsBudgetOverride] = React.useState(false);
  const [highValueAck, setHighValueAck] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const next = await api<GroupOrderView>(`/group-orders/${code}`);
      setView(next);
      setLoadError(null);
    } catch (err) {
      setLoadError(apiMessage(err));
    } finally {
      setLoading(false);
    }
  }, [code]);

  React.useEffect(() => {
    try {
      setMemberName(window.localStorage.getItem(NAME_KEY) ?? "");
    } catch {
      // Ignore storage failures.
    }
    void load();
  }, [load]);

  const status = view?.group.status;
  React.useEffect(() => {
    if (status !== "OPEN") return;
    const timer = window.setInterval(() => {
      void load();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [load, status]);

  const dishes = view?.menu.dishes ?? [];
  const categories = React.useMemo(() => {
    return Array.from(new Set(dishes.map((d) => d.category || "Menu")));
  }, [dishes]);
  const visibleDishes = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return dishes.filter((d) => {
      if (category !== "All" && (d.category || "Menu") !== category) return false;
      if (!q) return true;
      return `${d.name} ${d.category} ${d.description} ${d.cuisine}`.toLowerCase().includes(q);
    });
  }, [dishes, search, category]);

  const trimmedName = memberName.trim();
  const myItems = React.useMemo(() => {
    if (!view || !trimmedName) return [];
    const lower = trimmedName.toLowerCase();
    return view.group.items.filter((i) => i.memberName.toLowerCase() === lower);
  }, [view, trimmedName]);

  function quantityFor(dishId: string): number {
    return myItems.find((i) => i.dishId === dishId)?.quantity ?? 0;
  }

  async function copyLink() {
    if (!view) return;
    try {
      await navigator.clipboard.writeText(view.group.shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked; the code is visible to copy manually.
    }
  }

  async function addDish(dishId: string) {
    if (!trimmedName) {
      setActionError("Enter your name first so friends know who added what.");
      return;
    }
    setActionError(null);
    setBusyDishId(dishId);
    try {
      const next = await api<GroupOrderView>(`/group-orders/${code}/items`, {
        method: "POST",
        body: { memberName: trimmedName, dishId, quantity: 1 },
      });
      setView(next);
      try {
        window.localStorage.setItem(NAME_KEY, trimmedName);
      } catch {
        // Ignore storage failures.
      }
    } catch (err) {
      setActionError(apiMessage(err));
    } finally {
      setBusyDishId(null);
    }
  }

  async function setItemQuantity(itemId: string, ownerName: string, quantity: number) {
    setActionError(null);
    setItemBusyId(itemId);
    try {
      const next =
        quantity <= 0
          ? await api<GroupOrderView>(`/group-orders/${code}/items/${itemId}`, {
              method: "DELETE",
              body: { memberName: ownerName },
            })
          : await api<GroupOrderView>(`/group-orders/${code}/items/${itemId}`, {
              method: "PATCH",
              body: { memberName: ownerName, quantity },
            });
      setView(next);
    } catch (err) {
      setActionError(apiMessage(err));
    } finally {
      setItemBusyId(null);
    }
  }

  async function requestPreview(override = false) {
    setCheckoutBusy(true);
    setCheckoutError(null);
    setActionError(null);
    try {
      const p = await api<PreviewOutput>(`/group-orders/${code}/checkout`, {
        method: "POST",
        body: override ? { acknowledgeBudgetOverride: true } : {},
      });
      setPreview(p);
      setNeedsBudgetOverride(false);
      setHighValueAck(false);
    } catch (err) {
      const message = apiMessage(err);
      const errorCode = err instanceof ApiError ? err.code : "";
      setCheckoutError(message);
      if (errorCode === "BUDGET_EXCEEDED") {
        setNeedsBudgetOverride(true);
      } else if (
        ["CART_CHANGED", "CONFIRMATION_EXPIRED", "CONFIRMATION_INVALID", "PROFILE_CHANGED"].includes(errorCode)
      ) {
        setPreview(null);
      }
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function confirmOrder() {
    if (!preview) return;
    setConfirming(true);
    setCheckoutError(null);
    try {
      const next = await api<GroupOrderView>(`/group-orders/${code}/confirm`, {
        method: "POST",
        body: {
          confirmationId: preview.confirmationId,
          ...(preview.requiresHighValueAcknowledgement ? { highValueAcknowledged: highValueAck } : {}),
        },
      });
      setPreview(null);
      setNeedsBudgetOverride(false);
      setView(next);
    } catch (err) {
      setCheckoutError(apiMessage(err));
      setPreview(null);
    } finally {
      setConfirming(false);
    }
  }

  const group = view?.group;
  const isPlaced = group?.status === "PLACED";
  const isClosed = group?.status === "CANCELLED";

  return (
    <div className="tg-app min-h-screen bg-bg">
      <header className="border-b border-border bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-baseline gap-1.5" aria-label="Twiggy home">
            <span className="font-editorial text-2xl tracking-tight text-cream">twiggy</span>
            <span className="ml-1.5 align-middle text-xs font-medium text-accent">Group</span>
          </Link>
          {group?.isHost ? (
            <Link href="/genie" className="inline-flex items-center gap-1.5 text-xs text-muted-strong hover:text-cream">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              Back to Genie
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <Users className="h-3.5 w-3.5 text-accent" aria-hidden />
              Shared group order
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        {loading ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-muted">
            <Loader2 className="h-6 w-6 animate-spin text-accent" aria-hidden />
            <p className="text-sm">Opening the group order…</p>
          </div>
        ) : !view || !group ? (
          <div className="tg-card mx-auto mt-12 max-w-md p-6 text-center">
            <AlertTriangle className="mx-auto h-6 w-6 text-warning" aria-hidden />
            <h1 className="mt-3 font-editorial text-2xl text-cream">Group order not found</h1>
            <p className="mt-2 text-sm text-muted-strong">
              {loadError ?? "Check the link and try again."}
            </p>
            <button type="button" onClick={() => void load()} className="tg-btn tg-btn-secondary mt-4 text-xs">
              Try again
            </button>
          </div>
        ) : (
          <>
            <section className="tg-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="tg-eyebrow flex items-center gap-2 text-accent">
                    <Users className="h-3.5 w-3.5" aria-hidden />
                    Group order · {group.code}
                  </p>
                  <h1 className="mt-2 font-editorial text-3xl leading-tight text-cream sm:text-4xl">
                    Order together from {group.restaurant.name}
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm text-muted-strong">
                    Share this link. Friends open it, enter their name and add dishes.{" "}
                    {group.isHost
                      ? "You review everything and place one combined order after preview."
                      : "Only the host can place the combined order."}
                  </p>
                </div>
                <span
                  className={cn(
                    "rounded-md border px-2 py-1 text-[11px]",
                    isPlaced
                      ? "border-success/40 bg-success/10 text-success"
                      : isClosed
                        ? "border-border text-muted"
                        : "border-accent/40 bg-accent/10 text-accent",
                  )}
                >
                  {isPlaced ? "Order placed" : isClosed ? "Closed" : "Open"}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-black/30 px-3 py-2 font-mono text-xs text-muted-strong">
                  {group.shareUrl}
                </code>
                <button type="button" onClick={() => void copyLink()} className="tg-btn tg-btn-secondary !py-2 text-xs">
                  {copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                  {copied ? "Copied" : "Copy link"}
                </button>
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  {isClosed ? "This group order expired or was closed." : `Open until ${formatTime(group.expiresAt)}`}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden />
                  Menu is filtered to the host&apos;s diet and allergen profile
                </span>
              </p>
            </section>

            {isPlaced && group.order ? (
              <section className="tg-card mt-5 border-success/30 p-6">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="tg-eyebrow text-success">Order placed</p>
                    <h2 className="mt-1 font-editorial text-2xl text-cream">{group.order.publicOrderNumber}</h2>
                    <p className="mt-1 text-sm text-muted-strong">
                      {group.restaurant.name} · {inr(group.order.total)} · Status {group.order.status}
                    </p>
                    <p className="mt-2 text-xs text-muted">
                      {group.isHost
                        ? "Track the live order status and delivery timeline."
                        : "The host placed the combined order. Thanks for adding your dishes."}
                    </p>
                    {group.isHost ? (
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Link href={`/orders/${group.order.orderId}`} className="tg-btn tg-btn-primary !py-2 text-xs">
                          View order
                        </Link>
                        <Link href="/genie" className="tg-btn tg-btn-secondary !py-2 text-xs">
                          Back to Genie
                        </Link>
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="mt-5 border-t border-border pt-4">
                  <p className="tg-eyebrow">What everyone ordered</p>
                  <ul className="mt-2 space-y-1.5">
                    {group.items.map((item) => (
                      <li key={item.itemId} className="flex justify-between gap-3 text-xs text-muted-strong">
                        <span>
                          <span className="text-cream">{item.memberName}</span> · {item.quantity} × {item.dishName}
                        </span>
                        <span>{inr(item.lineTotal)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            ) : isClosed ? (
              <section className="tg-card mt-5 p-6">
                <h2 className="font-editorial text-2xl text-cream">This group order is closed</h2>
                <p className="mt-2 text-sm text-muted-strong">
                  Group orders stay open for 24 hours. Start a new one from Genie and share the fresh link.
                </p>
                {group.items.length > 0 ? (
                  <ul className="mt-4 space-y-1.5">
                    {group.items.map((item) => (
                      <li key={item.itemId} className="flex justify-between gap-3 text-xs text-muted-strong">
                        <span>
                          <span className="text-cream">{item.memberName}</span> · {item.quantity} × {item.dishName}
                        </span>
                        <span>{inr(item.lineTotal)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : (
              <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.9fr)]">
                <div className="space-y-4">
                  <section className="tg-card p-4">
                    <label htmlFor="group-member-name" className="tg-eyebrow">
                      Your name
                    </label>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        id="group-member-name"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        maxLength={40}
                        placeholder="e.g. Riya"
                        className="tg-input min-w-[180px] flex-1"
                        autoComplete="given-name"
                      />
                      {trimmedName ? (
                        <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] text-accent">
                          Adding as {trimmedName}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 text-[11px] text-muted">
                      Use the same name to add more dishes or edit your items. Everything updates live for the host.
                    </p>
                  </section>

                  <section className="tg-card overflow-hidden">
                    <div className="border-b border-border p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="tg-eyebrow">{group.restaurant.name} menu</p>
                          <p className="mt-1 text-[11px] text-muted">
                            {dishes.length} dish{dishes.length === 1 ? "" : "es"} safe for the host&apos;s profile
                          </p>
                        </div>
                        <input
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Search dishes…"
                          className="tg-input !w-auto min-w-[180px] flex-1 sm:max-w-[240px]"
                          aria-label="Search menu"
                        />
                      </div>
                      <div className="tg-scroll-thin mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
                        {["All", ...categories].map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setCategory(cat)}
                            className={cn(
                              "shrink-0 rounded-full border px-3 py-1 text-[11px] transition-colors",
                              category === cat
                                ? "border-accent bg-accent/15 text-cream"
                                : "border-border text-muted-strong hover:border-border-strong hover:text-cream",
                            )}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                    {actionError ? (
                      <div className="border-b border-border p-3">
                        <InlineError message={actionError} />
                      </div>
                    ) : null}
                    {visibleDishes.length === 0 ? (
                      <p className="p-6 text-center text-sm text-muted">No dishes match that search.</p>
                    ) : (
                      <ul className="divide-y divide-border">
                        {visibleDishes.map((dish) => {
                          const count = quantityFor(dish.dishId);
                          const busy = busyDishId === dish.dishId;
                          return (
                            <li key={dish.dishId} className="flex gap-3 p-4">
                              {dish.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={dish.imageUrl}
                                  alt=""
                                  loading="lazy"
                                  className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover"
                                />
                              ) : null}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                                  <div className="min-w-0">
                                    <h3 className="font-editorial text-base leading-snug text-cream">{dish.name}</h3>
                                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted">
                                      {dish.description}
                                    </p>
                                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-strong">
                                      <span className="font-medium text-cream">{inr(dish.price)}</span>
                                      <span>·</span>
                                      <span>{dish.category}</span>
                                      <span>·</span>
                                      <span>{dish.diet === "veg" ? "Veg" : dish.diet === "nonveg" ? "Non-veg" : dish.diet === "eggetarian" ? "Eggetarian" : "Jain"}</span>
                                      {dish.isJainFriendly ? <span>· Jain-friendly</span> : null}
                                      {dish.allergens.length > 0 ? (
                                        <span>· Contains: {dish.allergens.join(", ")}</span>
                                      ) : null}
                                    </p>
                                  </div>
                                  <div className="shrink-0">
                                    {count > 0 ? (
                                      <div className="flex items-center gap-1.5 rounded-lg border border-border bg-black/25 p-1">
                                        <button
                                          type="button"
                                          disabled={itemBusyId !== null}
                                          onClick={() => {
                                            const item = myItems.find((i) => i.dishId === dish.dishId);
                                            if (item) void setItemQuantity(item.itemId, item.memberName, count - 1);
                                          }}
                                          className="flex h-7 w-7 items-center justify-center rounded-md text-cream hover:bg-white/10 disabled:opacity-40"
                                          aria-label={`Remove one ${dish.name}`}
                                        >
                                          <Minus className="h-3.5 w-3.5" aria-hidden />
                                        </button>
                                        <span className="min-w-5 text-center text-xs tabular-nums text-cream">{count}</span>
                                        <button
                                          type="button"
                                          disabled={itemBusyId !== null || count >= 20}
                                          onClick={() => {
                                            const item = myItems.find((i) => i.dishId === dish.dishId);
                                            if (item) void setItemQuantity(item.itemId, item.memberName, count + 1);
                                          }}
                                          className="flex h-7 w-7 items-center justify-center rounded-md text-cream hover:bg-white/10 disabled:opacity-40"
                                          aria-label={`Add one more ${dish.name}`}
                                        >
                                          <Plus className="h-3.5 w-3.5" aria-hidden />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={busy || !dish.isAvailable}
                                        onClick={() => void addDish(dish.dishId)}
                                        className="tg-btn tg-btn-secondary !py-2 text-xs"
                                      >
                                        {busy ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                        ) : (
                                          <Plus className="h-3.5 w-3.5" aria-hidden />
                                        )}
                                        Add
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </div>

                <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
                  <section className="tg-card overflow-hidden">
                    <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                      <p className="tg-eyebrow flex items-center gap-2">
                        <ShoppingBag className="h-3.5 w-3.5 text-accent" aria-hidden />
                        Group tray
                      </p>
                      <span className="text-[11px] text-muted">
                        {group.memberCount} member{group.memberCount === 1 ? "" : "s"} · {group.itemCount} item
                        {group.itemCount === 1 ? "" : "s"}
                      </span>
                    </header>
                    {group.items.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs leading-relaxed text-muted">
                        No dishes yet. Enter your name and add something from the menu.
                      </p>
                    ) : (
                      <div className="divide-y divide-border">
                        {group.members.map((member) => {
                          const memberItems = group.items.filter((i) => i.memberId === member.memberId);
                          const isMe = trimmedName.toLowerCase() === member.name.toLowerCase();
                          return (
                            <div key={member.memberId} className="px-4 py-3">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-medium text-cream">
                                  {member.name}
                                  {isMe ? <span className="ml-1.5 text-[10px] text-accent">(you)</span> : null}
                                </p>
                                <span className="text-[11px] tabular-nums text-muted-strong">{inr(member.subtotal)}</span>
                              </div>
                              <ul className="mt-2 space-y-1.5">
                                {memberItems.map((item) => {
                                  const mine = item.memberName.toLowerCase() === trimmedName.toLowerCase();
                                  const busy = itemBusyId === item.itemId;
                                  return (
                                    <li key={item.itemId} className="flex items-center justify-between gap-2 text-xs">
                                      <span className="min-w-0 flex-1 text-muted-strong">
                                        {item.quantity} × {item.dishName}
                                      </span>
                                      <span className="tabular-nums text-cream">{inr(item.lineTotal)}</span>
                                      {mine ? (
                                        <span className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={itemBusyId !== null}
                                            onClick={() =>
                                              void setItemQuantity(
                                                item.itemId,
                                                item.memberName,
                                                Math.max(0, item.quantity - 1),
                                              )
                                            }
                                            className="rounded p-1 text-muted hover:bg-white/5 hover:text-cream disabled:opacity-40"
                                            aria-label={`Remove one ${item.dishName}`}
                                          >
                                            <Minus className="h-3 w-3" aria-hidden />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={itemBusyId !== null || item.quantity >= 20}
                                            onClick={() =>
                                              void setItemQuantity(item.itemId, item.memberName, item.quantity + 1)
                                            }
                                            className="rounded p-1 text-muted hover:bg-white/5 hover:text-cream disabled:opacity-40"
                                            aria-label={`Add one more ${item.dishName}`}
                                          >
                                            <Plus className="h-3 w-3" aria-hidden />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={itemBusyId !== null}
                                            onClick={() => void setItemQuantity(item.itemId, item.memberName, 0)}
                                            className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                                            aria-label={`Remove ${item.dishName}`}
                                          >
                                            {busy ? (
                                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                                            ) : (
                                              <Trash2 className="h-3 w-3" aria-hidden />
                                            )}
                                          </button>
                                        </span>
                                      ) : null}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="space-y-1.5 border-t border-border px-4 py-3 text-xs">
                      <div className="flex justify-between text-muted-strong">
                        <span>Subtotal</span>
                        <span className="tabular-nums">{inr(group.subtotal)}</span>
                      </div>
                      <div className="flex justify-between text-muted-strong">
                        <span>Delivery fee</span>
                        <span className="tabular-nums">{inr(group.deliveryFee)}</span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-1.5 font-editorial text-lg text-cream">
                        <span>Total</span>
                        <span className="tabular-nums">{inr(group.total)}</span>
                      </div>
                    </div>
                  </section>

                  {group.isHost ? (
                    <section className="tg-card p-4">
                      {preview ? (
                        <div>
                          <p className="tg-eyebrow text-accent">Review before placing</p>
                          <p className="mt-1 text-xs text-muted-strong">
                            {preview.restaurant.name} · ETA ~{preview.etaMinutes} min
                          </p>
                          <ul className="mt-3 space-y-1.5 border-y border-border py-3">
                            {preview.items.map((item) => (
                              <li key={item.dishId} className="flex justify-between gap-2 text-xs">
                                <span className="text-muted-strong">
                                  {item.quantity} × {item.name}
                                </span>
                                <span className="tabular-nums text-cream">{inr(item.lineTotal)}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-2 space-y-1 text-xs text-muted-strong">
                            <div className="flex justify-between">
                              <span>Subtotal</span>
                              <span className="tabular-nums">{inr(preview.subtotal)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span>Delivery fee</span>
                              <span className="tabular-nums">{inr(preview.deliveryFee)}</span>
                            </div>
                            <div className="flex justify-between font-editorial text-lg text-cream">
                              <span>Total</span>
                              <span className="tabular-nums">{inr(preview.total)}</span>
                            </div>
                          </div>
                          {preview.budget === null ? (
                            <p className="mt-2 text-[11px] text-warning">
                              Budget limit lifted for this order only.
                            </p>
                          ) : null}
                          {preview.requiresHighValueAcknowledgement ? (
                            <label className="mt-3 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-[11.5px] text-cream">
                              <input
                                type="checkbox"
                                checked={highValueAck}
                                onChange={(e) => setHighValueAck(e.target.checked)}
                                className="mt-0.5 accent-[var(--tg-accent)]"
                              />
                              <span>
                                I understand this order total is above {inr(preview.highValueThreshold)} and want to place
                                it.
                              </span>
                            </label>
                          ) : null}
                          {checkoutError ? (
                            <div className="mt-3">
                              <InlineError message={checkoutError} />
                            </div>
                          ) : null}
                          <div className="mt-4 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void confirmOrder()}
                              disabled={
                                confirming || (preview.requiresHighValueAcknowledgement && !highValueAck)
                              }
                              className="tg-btn tg-btn-primary flex-1 !py-2.5 text-xs"
                            >
                              {confirming ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              ) : (
                                <Check className="h-3.5 w-3.5" aria-hidden />
                              )}
                              Place order · {inr(preview.total)}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPreview(null);
                                setCheckoutError(null);
                              }}
                              disabled={confirming}
                              className="tg-btn tg-btn-secondary !py-2.5 text-xs"
                            >
                              Back to edit
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <p className="tg-eyebrow text-accent">Host checkout</p>
                          <p className="mt-1 text-xs leading-relaxed text-muted-strong">
                            Review the combined tray, then place one order with your delivery address on file.
                          </p>
                          {checkoutError ? (
                            <div className="mt-3">
                              <InlineError message={checkoutError} />
                            </div>
                          ) : null}
                          {needsBudgetOverride ? (
                            <button
                              type="button"
                              onClick={() => void requestPreview(true)}
                              disabled={checkoutBusy}
                              className="tg-btn tg-btn-primary mt-3 w-full !py-2.5 text-xs"
                            >
                              {checkoutBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              ) : null}
                              Proceed above budget for this order
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void requestPreview(false)}
                              disabled={checkoutBusy || group.items.length === 0}
                              className="tg-btn tg-btn-primary mt-3 w-full !py-2.5 text-xs"
                            >
                              {checkoutBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                              )}
                              Review &amp; place group order
                            </button>
                          )}
                          <p className="mt-2 text-[11px] text-muted">
                            You will see a preview and confirm before anything is placed.
                          </p>
                        </div>
                      )}
                    </section>
                  ) : (
                    <section className="tg-card p-4">
                      <p className="tg-eyebrow text-accent">Waiting for the host</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-strong">
                        Only the host can place the combined order. Your items show up here live for them.
                      </p>
                    </section>
                  )}
                </aside>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-cream">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden />
      <span>{message}</span>
    </p>
  );
}
