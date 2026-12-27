"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Info, Plus, ShoppingBag, Trash2 } from "lucide-react";
import type { CartOutput, DishOutput, GetMenuOutput } from "@twiggy/contracts";
import { api, ApiError, apiMessage } from "@/lib/client";
import { cn, inr, spiceLabel } from "@/lib/utils";
import {
  AllergenDisclosure,
  Badge,
  Button,
  DietBadge,
  FoodImage,
  InlineNote,
  QuantityStepper,
  Rating,
  SpiceMeter,
} from "@/components/ui";
import { useCart } from "@/components/cart/CartProvider";
import { Modal } from "@/components/overlays";

export function RestaurantMenu({ menu, orderable }: { menu: GetMenuOutput; orderable: boolean }) {
  const { cart, setCart, openCart } = useCart();
  const [category, setCategory] = React.useState<string>("All");
  const [detailDish, setDetailDish] = React.useState<DishOutput | null>(null);
  const [busyDishId, setBusyDishId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [pendingReplace, setPendingReplace] = React.useState<{ dishId: string; quantity: number; existingRestaurant: string } | null>(null);

  const categories = React.useMemo(() => ["All", ...menu.categories], [menu.categories]);
  const dishes = React.useMemo(
    () => (category === "All" ? menu.dishes : menu.dishes.filter((d) => d.category === category)),
    [category, menu.dishes],
  );

  React.useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const cartItemsByDish = React.useMemo(() => {
    const map = new Map<string, { itemId: string; quantity: number }>();
    if (cart?.restaurant?.restaurantId === menu.restaurant.restaurantId) {
      for (const item of cart.items) map.set(item.dishId, { itemId: item.itemId, quantity: item.quantity });
    }
    return map;
  }, [cart, menu.restaurant.restaurantId]);

  async function addDish(dish: DishOutput, quantity: number, replaceExisting = false) {
    setBusyDishId(dish.dishId);
    setError(null);
    try {
      const updated = await api<CartOutput>("/cart/items", {
        method: "POST",
        body: { dishId: dish.dishId, quantity, ...(replaceExisting ? { replaceExistingRestaurant: true } : {}) },
      });
      setCart(updated);
      setPendingReplace(null);
      setNotice(`Added ${quantity} × ${dish.name} to your cart.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "CART_RESTAURANT_MISMATCH") {
        setPendingReplace({
          dishId: dish.dishId,
          quantity,
          existingRestaurant: cart?.restaurant?.name ?? "another restaurant",
        });
      } else {
        setError(apiMessage(err));
      }
    } finally {
      setBusyDishId(null);
    }
  }

  async function changeQuantity(itemId: string, quantity: number) {
    setError(null);
    setBusyDishId(itemId);
    try {
      const updated =
        quantity <= 0
          ? await api<CartOutput>(`/cart/items/${itemId}`, { method: "DELETE" })
          : await api<CartOutput>(`/cart/items/${itemId}`, { method: "PATCH", body: { quantity } });
      setCart(updated);
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusyDishId(null);
    }
  }

  const pendingDish = pendingReplace ? menu.dishes.find((d) => d.dishId === pendingReplace.dishId) : null;

  return (
    <div className="mx-auto w-full max-w-content px-5 py-8 md:px-8 lg:px-12">
      {/* Profile filter note */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="tg-eyebrow">Showing dishes that fit your profile</span>
          <Badge tone="accent">{menu.appliedConstraints.diet}</Badge>
          {menu.appliedConstraints.excludedAllergens.length > 0 ? (
            menu.appliedConstraints.excludedAllergens.map((a) => (
              <Badge key={a} tone="neutral">
                No {a.replace(/_/g, " ")}
              </Badge>
            ))
          ) : (
            <Badge tone="neutral">No allergens excluded</Badge>
          )}
        </div>
        <Link href="/order" className="tg-link text-xs text-muted-strong">
          Back to ordering
        </Link>
      </div>

      {!orderable ? (
        <div className="mt-5">
          <InlineNote tone="danger" className="!p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              This restaurant is closed or not accepting orders right now. You can browse the menu, but dishes cannot
              be added to your cart.
            </span>
          </InlineNote>
        </div>
      ) : null}

      {/* Category tabs */}
      <div className="tg-scroll-thin mt-6 flex gap-2 overflow-x-auto border-b border-border pb-3" role="tablist" aria-label="Menu categories">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={category === c}
            onClick={() => setCategory(c)}
            className={cn(
              "shrink-0 rounded-md border px-3 py-1.5 text-xs transition-colors",
              category === c
                ? "border-border-strong bg-soft text-cream"
                : "border-border text-muted hover:border-border-strong hover:text-cream",
            )}
          >
            {c}
          </button>
        ))}
      </div>

      {notice ? (
        <InlineNote tone="success" className="mt-5">
          <span role="status">{notice}</span>
        </InlineNote>
      ) : null}
      {error ? (
        <InlineNote tone="danger" className="mt-5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span role="alert">{error}</span>
        </InlineNote>
      ) : null}

      {/* Dishes */}
      {dishes.length === 0 ? (
        <div className="tg-card mt-8 px-6 py-12 text-center">
          <p className="font-editorial text-xl text-cream">No dishes here fit your profile</p>
          <p className="mt-2 text-sm text-muted">
            Try another category, or update your profile if your restrictions have changed.
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
          {dishes.map((dish) => {
            const inCart = cartItemsByDish.get(dish.dishId);
            const canAdd = orderable && dish.isAvailable;
            const busy = busyDishId === dish.dishId || (inCart ? busyDishId === inCart.itemId : false);
            return (
              <article key={dish.dishId} className="group flex flex-col">
                <button
                  type="button"
                  onClick={() => setDetailDish(dish)}
                  className="relative block w-full overflow-hidden rounded-lg border border-border text-left"
                  aria-label={`View details for ${dish.name}`}
                >
                  <FoodImage
                    src={dish.imageUrl}
                    alt={dish.name}
                    className={cn("aspect-[16/10] w-full", !canAdd && "opacity-60 grayscale")}
                  />
                  <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent" aria-hidden />
                  {!dish.isAvailable ? (
                    <span className="absolute left-3 top-3 rounded-md border border-danger/40 bg-black/65 px-2.5 py-1 text-[11px] text-[#e4a99d] backdrop-blur">
                      Unavailable
                    </span>
                  ) : null}
                  {dish.isJainFriendly && dish.isAvailable ? (
                    <span className="absolute left-3 top-3 rounded-md border border-success/40 bg-black/55 px-2.5 py-1 text-[11px] text-[#b9d3b1] backdrop-blur">
                      Jain-friendly
                    </span>
                  ) : null}
                  <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-1 backdrop-blur">
                    <Rating value={dish.rating} />
                  </span>
                </button>

                <div className="mt-3.5 flex flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-editorial text-xl leading-tight text-cream">{dish.name}</h2>
                    <span className="shrink-0 font-editorial text-lg text-cream">{inr(dish.price)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <DietBadge diet={dish.diet} />
                    <SpiceMeter level={dish.spiceLevel} />
                    {dish.isJainFriendly ? <span className="text-[11px] text-success">Jain-friendly</span> : null}
                  </div>
                  {dish.description ? (
                    <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted">{dish.description}</p>
                  ) : null}
                  <AllergenDisclosure
                    allergens={dish.allergens}
                    mayContain={dish.mayContainAllergens}
                    className="mt-2.5"
                  />
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
                    <Clock className="h-3.5 w-3.5 text-accent" aria-hidden />
                    {dish.prepMinutes} min prep
                    {dish.etaMinutes !== null ? ` · ${dish.etaMinutes} min ETA with delivery` : ""}
                  </p>

                  <div className="mt-4 flex items-center gap-2 pt-1">
                    {inCart ? (
                      <>
                        <QuantityStepper
                          quantity={inCart.quantity}
                          onChange={(q) => void changeQuantity(inCart.itemId, q)}
                          disabled={busy || !canAdd}
                          label={`Quantity for ${dish.name}`}
                          min={1}
                        />
                        <button
                          type="button"
                          onClick={() => void changeQuantity(inCart.itemId, 0)}
                          disabled={busy}
                          className="rounded-sm p-2 text-muted transition-colors hover:text-danger disabled:opacity-40"
                          aria-label={`Remove ${dish.name} from cart`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="flex-1"
                        disabled={!canAdd || busy}
                        onClick={() => void addDish(dish, 1)}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden />
                        {!dish.isAvailable ? "Unavailable" : !orderable ? "Restaurant closed" : busy ? "Adding…" : "Add to cart"}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailDish(dish)}
                      className="inline-flex items-center gap-1 rounded-sm px-2 py-2 text-[11px] text-muted-strong transition-colors hover:text-cream"
                    >
                      <Info className="h-3.5 w-3.5" aria-hidden />
                      Details
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {cart && cart.items.length > 0 ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4 lg:hidden">
          <button
            type="button"
            onClick={openCart}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-accent px-5 py-3 text-sm font-medium text-[#120d08] shadow-panel"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden />
            View cart · {cart.items.reduce((n, i) => n + i.quantity, 0)} item
            {cart.items.reduce((n, i) => n + i.quantity, 0) === 1 ? "" : "s"} · {inr(cart.total)}
          </button>
        </div>
      ) : null}

      {/* Replace cart confirmation */}
      <Modal
        open={pendingReplace !== null}
        onOpenChange={(open) => {
          if (!open) setPendingReplace(null);
        }}
        title="Start a new cart?"
        description="Your cart can only hold dishes from one restaurant."
      >
        <p className="text-sm leading-relaxed text-muted-strong">
          Your cart has dishes from <span className="text-cream">{pendingReplace?.existingRestaurant}</span>. Adding{" "}
          <span className="text-cream">{pendingDish?.name}</span> from {menu.restaurant.name} will replace your
          current cart.
        </p>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setPendingReplace(null)}>
            Keep my current cart
          </Button>
          <Button
            disabled={busyDishId !== null}
            onClick={() => {
              if (pendingDish && pendingReplace) {
                void addDish(pendingDish, pendingReplace.quantity, true);
              }
            }}
          >
            Replace cart & add dish
          </Button>
        </div>
      </Modal>

      {/* Dish details */}
      <Modal
        open={detailDish !== null}
        onOpenChange={(open) => {
          if (!open) setDetailDish(null);
        }}
        title={detailDish?.name ?? "Dish details"}
        description={detailDish ? `${menu.restaurant.name} · ${inr(detailDish.price)}` : undefined}
        className="max-w-xl"
        footer={
          detailDish ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11px] leading-relaxed text-muted">
                Severe allergy? Tell the restaurant directly. We flag what the data says and never promise a dish is
                allergen-free.
              </p>
              <Button
                disabled={!orderable || !detailDish.isAvailable || busyDishId === detailDish.dishId}
                onClick={() => {
                  const target = detailDish;
                  setDetailDish(null);
                  void addDish(target, 1);
                }}
                className="shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden />
                {!orderable ? "Restaurant closed" : !detailDish.isAvailable ? "Unavailable" : `Add for ${inr(detailDish.price)}`}
              </Button>
            </div>
          ) : null
        }
      >
        {detailDish ? (
          <div className="space-y-4">
            <FoodImage src={detailDish.imageUrl} alt={detailDish.name} className="aspect-[16/9] w-full rounded-lg border border-border" />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <DietBadge diet={detailDish.diet} />
              <SpiceMeter level={detailDish.spiceLevel} />
              <span className="text-[11px] text-muted-strong">{detailDish.category}</span>
              <span className="text-[11px] text-muted-strong">· {detailDish.cuisine} cuisine</span>
              {detailDish.isJainFriendly ? <Badge tone="success">Jain-friendly</Badge> : null}
            </div>
            {detailDish.description ? (
              <p className="text-sm leading-relaxed text-muted-strong">{detailDish.description}</p>
            ) : (
              <p className="text-sm leading-relaxed text-muted">The restaurant has not provided a description for this dish.</p>
            )}
            <div className="rounded-lg border border-border bg-white/[0.02] p-3.5">
              <p className="mb-2 text-xs font-medium text-cream">Allergens &amp; ingredients</p>
              <AllergenDisclosure allergens={detailDish.allergens} mayContain={detailDish.mayContainAllergens} />
              {detailDish.ingredients.length > 0 ? (
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted-strong">
                  Ingredients: {detailDish.ingredients.join(", ")}
                </p>
              ) : (
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                  Ingredient list not provided by the restaurant.
                </p>
              )}
            </div>
            <dl className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg border border-border p-3">
                <dt className="tg-eyebrow !text-[10px]">Prep</dt>
                <dd className="mt-1 font-editorial text-lg text-cream">{detailDish.prepMinutes} min</dd>
              </div>
              <div className="rounded-lg border border-border p-3">
                <dt className="tg-eyebrow !text-[10px]">Spice</dt>
                <dd className="mt-1 font-editorial text-lg text-cream">{spiceLabel(detailDish.spiceLevel)}</dd>
              </div>
              <div className="rounded-lg border border-border p-3">
                <dt className="tg-eyebrow !text-[10px]">Rating</dt>
                <dd className="mt-1 font-editorial text-lg text-cream">{detailDish.rating.toFixed(1)}</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
