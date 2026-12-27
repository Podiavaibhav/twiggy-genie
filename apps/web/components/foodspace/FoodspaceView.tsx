"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  Clock,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Copy,
  Link2,
  Loader2,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sun,
  Users,
  UtensilsCrossed,
  Wind,
} from "lucide-react";
import type {
  CartOutput,
  DishSummary,
  GroupOrderOutput,
  MomentOutput,
  ProfileOutput,
  RestaurantResult,
  SearchRestaurantsOutput,
  UserMemoryOutput,
} from "@twiggy/contracts";
import { api, ApiError, apiMessage } from "@/lib/client";
import { cn, DIET_LABELS, inr, spiceLabel } from "@/lib/utils";
import { Badge, Button, DietBadge, InlineNote, Skeleton } from "@/components/ui";
import { useCart } from "@/components/cart/CartProvider";

type Suggestion = { dish: DishSummary; restaurant: RestaurantResult };

const MOODS = [
  { id: "auto", label: "Auto for now", query: null },
  { id: "dosa", label: "Dosa o'clock", query: "dosa" },
  { id: "biryani", label: "Biryani mood", query: "biryani" },
  { id: "paneer", label: "Paneer please", query: "paneer" },
  { id: "chaat", label: "Chaat break", query: "chaat" },
  { id: "noodles", label: "Noodle night", query: "noodles" },
  { id: "dessert", label: "Something sweet", query: "dessert" },
] as const;

type MoodId = (typeof MOODS)[number]["id"];

const PART_META: Record<string, { label: string; line: string; greeting: string }> = {
  breakfast: {
    label: "breakfast",
    line: "Start slow. Something warm and filling fits right now.",
    greeting: "Good morning",
  },
  lunch: {
    label: "lunch",
    line: "Midday fuel — hearty, quick and kind to your budget.",
    greeting: "Good afternoon",
  },
  "afternoon-snack": {
    label: "snack o'clock",
    line: "A small craving is still a craving. Handle it properly.",
    greeting: "Good afternoon",
  },
  dinner: {
    label: "dinner",
    line: "The day is done. You earned a proper plate.",
    greeting: "Good evening",
  },
  "late-night": {
    label: "late-night",
    line: "Kitchens that are still up, dishes that are easy on the night.",
    greeting: "Still up",
  },
};

function partOfDayForHour(hour: number): string {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "afternoon-snack";
  if (hour >= 19 && hour < 23) return "dinner";
  return "late-night";
}

function isRainy(weather: MomentOutput["weather"]): boolean {
  if (!weather) return false;
  return weather.precipitationMm > 0 || /rain|drizzle|shower|thunder|storm/i.test(weather.condition);
}

function autoQuery(partOfDay: string, weather: MomentOutput["weather"]): string {
  if (isRainy(weather)) return "dosa";
  if (weather && weather.temperatureC >= 32) return "chaat";
  switch (partOfDay) {
    case "breakfast":
      return "dosa";
    case "lunch":
      return "biryani";
    case "afternoon-snack":
      return "chaat";
    case "dinner":
      return "paneer";
    case "late-night":
      return "idli";
    default:
      return "biryani";
  }
}

function weatherLine(weather: MomentOutput["weather"]): string {
  if (!weather) return "Live weather is resting, so we are reading the clock instead.";
  const temp = Math.round(weather.temperatureC);
  if (isRainy(weather)) return `${temp}°C and rainy outside. Hot, comforting food wins.`;
  if (weather.temperatureC >= 32) return `${temp}°C and warm out there. Something zingy and light hits better.`;
  if (weather.temperatureC <= 18) return `${temp}°C and chilly. Go for something warm.`;
  return `${temp}°C, ${weather.condition.toLowerCase()}. Fine weather to eat well.`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function FoodspaceView({ profile }: { profile: ProfileOutput }) {
  const router = useRouter();
  const { cart, setCart, openCart } = useCart();

  // Moment + memory
  const [moment, setMoment] = React.useState<MomentOutput | null>(null);
  const [memory, setMemory] = React.useState<UserMemoryOutput | null>(null);
  const [istClock, setIstClock] = React.useState<string | null>(null);
  const [istHour, setIstHour] = React.useState<number | null>(null);
  const [istDate, setIstDate] = React.useState<string | null>(null);

  // Suggestions
  const [mood, setMood] = React.useState<MoodId>("auto");
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = React.useState(true);
  const [suggestError, setSuggestError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [busyDishId, setBusyDishId] = React.useState<string | null>(null);
  const [addedDishId, setAddedDishId] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<{ dishId: string; restaurant: string } | null>(null);

  // Usual order
  const [usualBusy, setUsualBusy] = React.useState(false);
  const [usualError, setUsualError] = React.useState<string | null>(null);
  const [usualConflict, setUsualConflict] = React.useState(false);

  // Friends / group orders
  const [groups, setGroups] = React.useState<GroupOrderOutput[]>([]);
  const [groupsLoading, setGroupsLoading] = React.useState(true);
  const [groupsError, setGroupsError] = React.useState<string | null>(null);
  const [restaurants, setRestaurants] = React.useState<RestaurantResult[]>([]);
  const [restaurantsLoading, setRestaurantsLoading] = React.useState(true);
  const [restaurantsError, setRestaurantsError] = React.useState<string | null>(null);
  const [selectedRestaurantId, setSelectedRestaurantId] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [newGroup, setNewGroup] = React.useState<GroupOrderOutput | null>(null);
  const [joinCode, setJoinCode] = React.useState("");
  const [joinError, setJoinError] = React.useState<string | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  // Toast
  const [toast, setToast] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [toast]);

  React.useEffect(() => {
    if (!addedDishId) return;
    const t = window.setTimeout(() => setAddedDishId(null), 2000);
    return () => window.clearTimeout(t);
  }, [addedDishId]);

  // Live IST clock, updated every 20 seconds.
  React.useEffect(() => {
    function tick() {
      const now = new Date();
      setIstClock(
        new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(now),
      );
      setIstHour(
        Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now)),
      );
      setIstDate(
        new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "short" }).format(now),
      );
    }
    tick();
    const id = window.setInterval(tick, 20000);
    return () => window.clearInterval(id);
  }, []);

  // Load moment + memory.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const m = await api<MomentOutput>("/agent/moment");
        if (!cancelled) setMoment(m);
      } catch {
        // Fall back to the local clock and hide weather.
      }
      try {
        const mem = await api<UserMemoryOutput>("/agent/memory");
        if (!cancelled) setMemory(mem);
      } catch {
        // Memory is optional.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadGroups = React.useCallback(async () => {
    try {
      const res = await api<{ groups: GroupOrderOutput[]; count: number }>("/group-orders");
      setGroups(res.groups);
      setGroupsError(null);
    } catch (err) {
      setGroupsError(apiMessage(err));
    } finally {
      setGroupsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadGroups();
    const id = window.setInterval(() => void loadGroups(), 12000);
    return () => window.clearInterval(id);
  }, [loadGroups]);

  // Open kitchens for starting a group order.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api<SearchRestaurantsOutput>("/restaurants?limit=20&sort=rating");
        if (cancelled) return;
        const open = res.restaurants.filter((r) => r.isOpen);
        setRestaurants(open);
        setSelectedRestaurantId((prev) => (prev && open.some((r) => r.restaurantId === prev) ? prev : open[0]?.restaurantId ?? ""));
        setRestaurantsError(open.length === 0 ? "No kitchens are open right now. Try again a little later." : null);
      } catch (err) {
        if (!cancelled) setRestaurantsError(apiMessage(err));
      } finally {
        if (!cancelled) setRestaurantsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const partOfDay = moment?.partOfDay ?? partOfDayForHour(istHour ?? 19);
  const partMeta = PART_META[partOfDay] ?? PART_META.dinner!;
  const weather = moment?.weather ?? null;
  const activeMood = MOODS.find((m) => m.id === mood) ?? MOODS[0];
  const searchQuery = activeMood.query ?? autoQuery(partOfDay, weather);
  const firstName = profile.name.split(" ")[0] || profile.name;

  // Dynamic suggestions react to time, weather, mood and profile rules.
  React.useEffect(() => {
    let cancelled = false;
    setSuggestLoading(true);
    setSuggestError(null);
    setConflict(null);
    (async () => {
      try {
        const [matched, topRated] = await Promise.all([
          api<SearchRestaurantsOutput>("/commerce/search", {
            method: "POST",
            body: { query: searchQuery, limit: 8 },
          }),
          api<SearchRestaurantsOutput>("/restaurants?limit=8&sort=rating").catch(() => null),
        ]);
        if (cancelled) return;

        const seenIds = new Set<string>();
        const seenNames = new Set<string>();
        const perRestaurant = new Map<string, number>();
        const picked: Suggestion[] = [];

        function collect(restaurants: RestaurantResult[], onlyUnseenNames: boolean) {
          for (const r of restaurants) {
            for (const d of r.matchingDishes) {
              if (picked.length >= 6) return;
              const baseName = d.name.replace(/\s*\([^)]*\)\s*/g, " ").trim().toLowerCase();
              if (seenIds.has(d.dishId)) continue;
              if (seenNames.has(baseName)) continue;
              if (onlyUnseenNames && seenNames.has(baseName)) continue;
              if ((perRestaurant.get(r.restaurantId) ?? 0) >= 2) continue;
              seenIds.add(d.dishId);
              seenNames.add(baseName);
              perRestaurant.set(r.restaurantId, (perRestaurant.get(r.restaurantId) ?? 0) + 1);
              picked.push({ dish: d, restaurant: r });
            }
          }
        }

        // First show matches for the active mood / time cue, then fill with top-rated safe dishes.
        collect(matched.restaurants, false);
        if (topRated) collect(topRated.restaurants, true);
        // If names were too repetitive, allow a second dish from an already seen base name.
        if (picked.length < 4) collect(matched.restaurants, false);
        setSuggestions(picked.slice(0, 6));
      } catch (err) {
        if (!cancelled) setSuggestError(apiMessage(err));
      } finally {
        if (!cancelled) setSuggestLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchQuery, refreshTick]);

  async function addSuggestion(s: Suggestion, replaceExisting = false) {
    setBusyDishId(s.dish.dishId);
    setSuggestError(null);
    setConflict(null);
    try {
      const updated = await api<CartOutput>("/cart/items", {
        method: "POST",
        body: {
          dishId: s.dish.dishId,
          quantity: 1,
          ...(replaceExisting ? { replaceExistingRestaurant: true } : {}),
        },
      });
      setCart(updated);
      setAddedDishId(s.dish.dishId);
      setToast(`${s.dish.name} from ${s.restaurant.name} is in your cart.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "CART_RESTAURANT_MISMATCH") {
        setConflict({ dishId: s.dish.dishId, restaurant: cart?.restaurant?.name ?? "another kitchen" });
      } else {
        setSuggestError(apiMessage(err));
      }
    } finally {
      setBusyDishId(null);
    }
  }

  async function addUsualToCart(replaceExisting = false) {
    if (!memory?.usualOrder) return;
    const items = memory.usualOrder.items.filter(
      (i): i is { dishId: string; dishName: string; quantity: number } => Boolean(i.dishId),
    );
    if (items.length === 0) {
      setUsualError("This usual order has no reusable dishes.");
      return;
    }
    setUsualBusy(true);
    setUsualError(null);
    setUsualConflict(false);
    try {
      let updated: CartOutput | null = null;
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        updated = await api<CartOutput>("/cart/items", {
          method: "POST",
          body: {
            dishId: item.dishId,
            quantity: item.quantity,
            ...(replaceExisting && i === 0 ? { replaceExistingRestaurant: true } : {}),
          },
        });
      }
      if (updated) {
        setCart(updated);
        setToast(`${memory.usualOrder.restaurantName} usual is back in your cart.`);
        openCart();
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "CART_RESTAURANT_MISMATCH") {
        setUsualConflict(true);
      } else {
        setUsualError(apiMessage(err));
      }
    } finally {
      setUsualBusy(false);
    }
  }

  async function createGroupOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRestaurantId) return;
    setCreating(true);
    setCreateError(null);
    try {
      const group = await api<GroupOrderOutput>("/group-orders", {
        method: "POST",
        body: { restaurantId: selectedRestaurantId },
      });
      setNewGroup(group);
      setGroups((prev) => [group, ...prev.filter((g) => g.code !== group.code)]);
      setToast(`Group order ${group.code} started. Share it with your friends.`);
    } catch (err) {
      setCreateError(apiMessage(err));
    } finally {
      setCreating(false);
    }
  }

  function joinGroupOrder(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase().replace(/\s+/g, "");
    if (code.length < 6) {
      setJoinError("Enter the full code from your friend's link.");
      return;
    }
    setJoinError(null);
    router.push(`/group/${encodeURIComponent(code)}`);
  }

  async function handleCopy(key: string, text: string) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    } else {
      setToast("Copy failed. Select the code and copy it by hand.");
    }
  }

  function groupLink(group: GroupOrderOutput): string {
    if (typeof window !== "undefined") return `${window.location.origin}/group/${group.code}`;
    return group.shareUrl;
  }

  const marqueeItems =
    suggestions.length > 0
      ? suggestions.map((s) => `${s.dish.name} · ${s.restaurant.name}`)
      : ["Dosa", "Biryani", "Paneer", "Chaat", "Noodles", "Something sweet"];

  return (
    <div className="mx-auto w-full max-w-content px-5 py-9 md:px-8 md:py-12 lg:px-12">
      {/* Hero: time, weather and greeting */}
      <section className="tg-rise relative overflow-hidden rounded-panel border border-border bg-elevated/70 p-6 sm:p-8 lg:p-10">
        <div className="relative grid gap-8 lg:grid-cols-[1.25fr_0.75fr] lg:items-center">
          <div>
            <p className="tg-eyebrow flex flex-wrap items-center gap-2 text-cream/70">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
              My Foodspace
              <span className="text-cream/35" aria-hidden>
                ·
              </span>
              {moment ? `${moment.weekday}, ${moment.date}` : istDate ?? "Today"}
            </p>
            <h1 className="mt-4 font-editorial text-4xl leading-[1.04] text-cream sm:text-5xl">
              {partMeta.greeting}, {firstName}
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-relaxed text-cream/75 sm:text-[15px]">
              It is <span className="font-medium text-cream">{istClock ?? moment?.localTime ?? "…"}</span> in{" "}
              <span className="font-medium text-cream">{moment?.city ?? profile.city}</span>. {weatherLine(weather)}{" "}
              {partMeta.line}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/genie" className="tg-btn tg-btn-primary">
                Ask Genie
              </Link>
              <a href="#friends" className="tg-btn tg-btn-secondary">
                <Users className="h-4 w-4" aria-hidden />
                Order with friends
              </a>
              <Link href="/order" className="tg-link inline-flex items-center gap-1.5 text-xs text-muted-strong">
                Browse kitchens <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-2 text-[11px]">
              <Badge tone="accent">{DIET_LABELS[profile.diet] ?? profile.diet}</Badge>
              {profile.allergens.length > 0 ? (
                profile.allergens.map((a) => (
                  <Badge key={a} tone="neutral">
                    No {a.replace(/_/g, " ")}
                  </Badge>
                ))
              ) : (
                <Badge tone="neutral">No allergens set</Badge>
              )}
              <Badge tone="neutral">Budget {inr(profile.budget)}</Badge>
              <span className="text-muted">Every suggestion below follows these rules.</span>
            </div>
          </div>

          {/* Weather card */}
          <div className="relative overflow-hidden rounded-panel border border-border bg-bg/45 p-5 sm:p-6">
            {weather ? (
              <div className="flex items-center gap-4">
                <WeatherArt weather={weather} />
                <div className="min-w-0">
                  <p className="tg-eyebrow text-cream/60">Right now in {moment?.city ?? profile.city}</p>
                  <p className="mt-2 font-editorial text-5xl leading-none text-cream sm:text-6xl">
                    {Math.round(weather.temperatureC)}°
                  </p>
                  <p className="mt-2 text-sm text-cream/85">{weather.condition}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-strong">
                    <span>Feels like {Math.round(weather.feelsLikeC)}°</span>
                    {weather.precipitationMm > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <CloudRain className="h-3 w-3 text-accent" aria-hidden />
                        {weather.precipitationMm} mm rain
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1">
                      <Wind className="h-3 w-3 text-accent" aria-hidden />
                      {isRainy(weather) ? "Rainy mood" : weather.temperatureC >= 30 ? "Warm day" : "Easy weather"}
                    </span>
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
                  <Clock className="relative h-10 w-10 text-cream/90" strokeWidth={1.5} aria-hidden />
                </div>
                <div>
                  <p className="tg-eyebrow text-cream/60">Your local time</p>
                  <p className="mt-2 font-editorial text-4xl leading-none text-cream">{istClock ?? "…"}</p>
                  <p className="mt-2 text-xs text-muted-strong">Live weather is not available right now.</p>
                </div>
              </div>
            )}
            <div className="mt-5 flex items-center justify-between gap-3 border-t border-cream/10 pt-4 text-[11px] text-cream/60">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden />
                {profile.city}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <UtensilsCrossed className="h-3.5 w-3.5 text-accent" aria-hidden />
                {partMeta.label}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Picks strip */}
      <div className="mt-4 rounded-panel border border-border bg-elevated/50 px-5 py-3.5">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-strong">
          {marqueeItems.slice(0, 6).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>

      {/* Dynamic suggestions */}
      <section className="tg-rise mt-10" style={{ animationDelay: "80ms" }}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="tg-eyebrow">Suggested for right now</p>
            <h2 className="mt-3 font-editorial text-3xl leading-tight text-cream sm:text-4xl">
              Picked for {partMeta.label}
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-muted-strong">
              Fresh picks from the clock, the weather and your mood. Every dish fits your diet, allergens and budget.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={suggestLoading}
            aria-label="Refresh suggestions"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", suggestLoading && "animate-spin")} aria-hidden />
            Refresh
          </Button>
        </div>

        <div className="tg-scroll-thin -mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Suggestion moods">
          {MOODS.map((m) => {
            const active = mood === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => setMood(m.id)}
                className={cn(
                  "shrink-0 rounded-md border px-3 py-1.5 text-xs transition-colors duration-150",
                  active
                    ? "border-border-strong bg-soft text-cream"
                    : "border-border text-muted hover:border-border-strong hover:text-cream",
                )}
              >
                {m.label}
              </button>
            );
          })}
          <span className="ml-1 hidden shrink-0 items-center px-2 text-xs text-muted sm:inline-flex">
            {mood === "auto" ? `Auto: ${searchQuery}` : `Searching: ${searchQuery}`}
          </span>
        </div>

        {conflict ? (
          <InlineNote tone="warning" className="mt-5 !p-3.5">
            <ShoppingBag className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
              <span>Your cart already has dishes from {conflict.restaurant}. Switch kitchens and start a new cart?</span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const s = suggestions.find((x) => x.dish.dishId === conflict.dishId);
                    if (s) void addSuggestion(s, true);
                  }}
                >
                  Switch kitchen
                </Button>
                <button type="button" className="text-xs text-muted underline-offset-2 hover:underline" onClick={() => setConflict(null)}>
                  Keep current
                </button>
              </div>
            </div>
          </InlineNote>
        ) : null}

        {suggestError ? (
          <InlineNote tone="danger" className="mt-5 !p-3.5">
            <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
              <span>{suggestError}</span>
              <Button variant="secondary" size="sm" onClick={() => setRefreshTick((t) => t + 1)}>
                Try again
              </Button>
            </div>
          </InlineNote>
        ) : null}

        {suggestLoading ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="tg-card space-y-3 p-5">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-7 w-2/3" />
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-10 w-full" />
              </div>
            ))}
          </div>
        ) : suggestions.length === 0 ? (
          <div className="tg-card mt-6 flex flex-col items-center px-5 py-10 text-center">
            <UtensilsCrossed className="mb-3 h-7 w-7 text-accent/70" aria-hidden />
            <p className="font-editorial text-xl text-cream">No safe matches for “{searchQuery}” right now.</p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-muted">
              Try “Auto for now” or another mood. We will not relax your diet or allergen rules.
            </p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => setMood("auto")}>
              Back to auto picks
            </Button>
          </div>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {suggestions.map((s, i) => {
              const busy = busyDishId === s.dish.dishId;
              const added = addedDishId === s.dish.dishId;
              return (
                <article
                  key={s.dish.dishId}
                  className="tg-card tg-rise group relative flex flex-col overflow-hidden p-5"
                  style={{ animationDelay: `${Math.min(i, 6) * 55}ms` }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={`/restaurants/${s.restaurant.restaurantId}`}
                      className="text-xs text-muted transition-colors hover:text-cream"
                    >
                      {s.restaurant.name}
                    </Link>
                    <Badge tone="neutral" className="shrink-0">
                      {s.dish.etaMinutes} min
                    </Badge>
                  </div>
                  <h3 className="mt-2 font-editorial text-2xl leading-tight text-cream transition-colors group-hover:text-accent">
                    {s.dish.name}
                  </h3>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-strong">
                    <span className="inline-flex items-center gap-1.5">
                      <DietBadge diet={s.dish.diet} />
                    </span>
                    <span>{spiceLabel(s.dish.spiceLevel)}</span>
                    <span className="text-muted">· {s.restaurant.cuisines[0] ?? s.restaurant.city}</span>
                  </div>
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
                    {s.dish.allergens.length > 0 ? (
                      s.dish.allergens.map((a) => (
                        <span key={a} className="rounded-full border border-border px-2 py-0.5">
                          contains {a.replace(/_/g, " ")}
                        </span>
                      ))
                    ) : (
                      <span>No declared allergens in this dish</span>
                    )}
                  </p>
                  <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-4">
                    <span className="font-editorial text-xl text-cream">{inr(s.dish.price)}</span>
                    <button
                      type="button"
                      onClick={() => void addSuggestion(s)}
                      disabled={busy}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors duration-150",
                        added
                          ? "border-success/50 bg-success/15 text-[#b9d3b1]"
                          : "border-accent/50 bg-accent/10 text-cream hover:bg-accent hover:text-bg",
                        busy && "opacity-70",
                      )}
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : added ? (
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden />
                      )}
                      {busy ? "Adding…" : added ? "Added" : "Add to cart"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Friends + usual order */}
      <div className="mt-12 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <section
          id="friends"
          className="tg-rise tg-card scroll-mt-24 overflow-hidden p-6 sm:p-7"
          style={{ animationDelay: "140ms" }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <p className="tg-eyebrow flex items-center gap-2">
                <Users className="h-3.5 w-3.5 text-accent" aria-hidden />
                Order with friends
              </p>
              <h2 className="mt-3 font-editorial text-3xl leading-tight text-cream sm:text-4xl">
                One link, everyone adds their dish
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-strong">
                Pick a kitchen and start a group order. Send the code to your friends. They add dishes from their own
                phones, and you check out with one preview and one confirmation.
              </p>
            </div>
            <span className="hidden rounded-md border border-border bg-elevated px-3 py-1.5 text-xs text-muted-strong sm:inline-flex sm:items-center sm:gap-1.5">
              <Link2 className="h-4 w-4 text-muted" aria-hidden />
              Live for 24 hours
            </span>
          </div>

          {/* Start a group order */}
          <form onSubmit={createGroupOrder} className="mt-6 grid gap-3 rounded-xl border border-border bg-elevated/70 p-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label htmlFor="foodspace-restaurant" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Pick a kitchen
              </label>
              <select
                id="foodspace-restaurant"
                value={selectedRestaurantId}
                onChange={(e) => setSelectedRestaurantId(e.target.value)}
                disabled={restaurantsLoading || restaurants.length === 0 || creating}
                className="tg-input"
              >
                {restaurantsLoading ? <option value="">Loading open kitchens…</option> : null}
                {!restaurantsLoading && restaurants.length === 0 ? <option value="">No open kitchens right now</option> : null}
                {restaurants.map((r) => (
                  <option key={r.restaurantId} value={r.restaurantId} className="bg-elevated">
                    {r.name} · {r.cuisines.slice(0, 2).join(", ")} · {r.etaMinutes} min
                  </option>
                ))}
              </select>
              {restaurantsError ? <p className="mt-1.5 text-[11px] text-danger">{restaurantsError}</p> : null}
            </div>
            <Button type="submit" disabled={creating || !selectedRestaurantId || restaurantsLoading}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Users className="h-4 w-4" aria-hidden />}
              {creating ? "Opening the table…" : "Start group order"}
            </Button>
          </form>

          {createError ? (
            <InlineNote tone="danger" className="mt-3 !p-3">
              <span>{createError}</span>
            </InlineNote>
          ) : null}

          {/* Newly created share card */}
          {newGroup ? (
            <div className="relative mt-4 overflow-hidden rounded-lg border border-accent/40 bg-accent/[0.07] p-4 sm:p-5">
              <div className="relative flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="tg-eyebrow text-accent">Your table is open at {newGroup.restaurant.name}</p>
                  <p className="mt-1 font-mono text-3xl text-cream">{newGroup.code}</p>
                  <p className="mt-1.5 text-[11px] text-muted-strong">
                    Share this code or link. Friends add dishes until you check out. Saved for 24 hours.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(`new-${newGroup.code}`, groupLink(newGroup))}
                    className="tg-btn tg-btn-secondary text-xs"
                  >
                    {copiedKey === `new-${newGroup.code}` ? (
                      <Check className="h-3.5 w-3.5" aria-hidden />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {copiedKey === `new-${newGroup.code}` ? "Link copied" : "Copy invite link"}
                  </button>
                  <Link href={`/group/${newGroup.code}`} className="tg-btn tg-btn-primary text-xs">
                    Open table <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </div>
              </div>
            </div>
          ) : null}

          {/* Join with code */}
          <form onSubmit={joinGroupOrder} className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto]">
            <div>
              <label htmlFor="foodspace-join-code" className="sr-only">
                Group order code
              </label>
              <input
                id="foodspace-join-code"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Got a code from a friend? Type it here"
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                className="tg-input font-medium uppercase tracking-[0.14em] placeholder:normal-case placeholder:tracking-normal"
              />
            </div>
            <Button type="submit" variant="secondary" disabled={joinCode.trim().length === 0}>
              Join their table
            </Button>
            {joinError ? <p className="text-[11px] text-danger sm:col-span-2">{joinError}</p> : null}
          </form>

          {/* Recent group orders */}
          <div className="mt-6 border-t border-border pt-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="tg-eyebrow">Your tables</p>
              <button
                type="button"
                onClick={() => void loadGroups()}
                className="inline-flex items-center gap-1.5 text-[11px] text-muted transition-colors hover:text-cream"
              >
                <RefreshCw className={cn("h-3 w-3", groupsLoading && "animate-spin")} aria-hidden />
                Refresh
              </button>
            </div>
            {groupsError ? (
              <p className="text-xs text-danger">{groupsError}</p>
            ) : groupsLoading ? (
              <div className="space-y-2.5">
                {Array.from({ length: 2 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-lg" />
                ))}
              </div>
            ) : groups.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-4 py-5 text-xs leading-relaxed text-muted">
                No group orders yet. Start one above and send the code to your people.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {groups.slice(0, 5).map((g) => {
                  const open = g.status === "OPEN";
                  return (
                    <li
                      key={g.code}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-elevated/60 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm text-cream">
                          {open ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden /> : null}
                          <span className="truncate font-medium">{g.restaurant.name}</span>
                          <span className="font-mono text-xs text-accent">{g.code}</span>
                          <span className="rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-strong">
                            {open ? "Collecting dishes" : g.status === "PLACED" ? "Order placed" : "Closed"}
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] text-muted">
                          {g.memberCount} {g.memberCount === 1 ? "person" : "people"} · {g.itemCount}{" "}
                          {g.itemCount === 1 ? "dish" : "dishes"} · {inr(g.total)}
                          {g.order ? ` · ${g.order.publicOrderNumber}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopy(`row-${g.code}`, groupLink(g))}
                          className="rounded-full border border-border p-2 text-muted transition-colors hover:border-border-strong hover:text-cream"
                          aria-label={`Copy invite link for ${g.code}`}
                          title="Copy invite link"
                        >
                          {copiedKey === `row-${g.code}` ? (
                            <Check className="h-3.5 w-3.5 text-accent" aria-hidden />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden />
                          )}
                        </button>
                        <Link
                          href={g.order ? `/orders/${g.order.orderId}` : `/group/${g.code}`}
                          className="tg-link inline-flex items-center gap-1 text-xs text-cream"
                        >
                          {open ? "Open table" : g.order ? "View order" : "View"}
                          <ArrowRight className="h-3 w-3" aria-hidden />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Your usual / memory */}
        <section className="tg-rise tg-card relative overflow-hidden p-6 sm:p-7" style={{ animationDelay: "210ms" }}>
          <div className="relative">
            <p className="tg-eyebrow flex items-center gap-2">
              <Moon className="h-3.5 w-3.5 text-accent" aria-hidden />
              Remembered by Genie
            </p>
            <h2 className="mt-3 font-editorial text-3xl leading-tight text-cream">
              Your usual order
            </h2>
            {memory ? (
              <p className="mt-2.5 text-sm leading-relaxed text-muted-strong">{memory.summary}</p>
            ) : (
              <p className="mt-2.5 text-sm leading-relaxed text-muted-strong">
                The more you chat with Genie and order, the better this corner knows your taste.
              </p>
            )}

            {memory?.usualOrder ? (
              <div className="mt-5 rounded-xl border border-border bg-elevated/70 p-4">
                <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span className="truncate text-cream/90">{memory.usualOrder.restaurantName}</span>
                  <span className="font-editorial text-lg normal-case tracking-normal text-cream">
                    {inr(memory.usualOrder.total)}
                  </span>
                </p>
                <ul className="mt-3 space-y-1.5">
                  {memory.usualOrder.items.map((item, i) => (
                    <li key={`${item.dishId ?? item.dishName}-${i}`} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-cream/90">
                        <span className="text-accent">{item.quantity}×</span> {item.dishName}
                      </span>
                    </li>
                  ))}
                </ul>
                {usualConflict ? (
                  <InlineNote tone="warning" className="mt-3 !p-3">
                    <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                      <span>Your cart has food from {cart?.restaurant?.name ?? "another kitchen"}. Swap it for your usual?</span>
                      <Button size="sm" variant="secondary" onClick={() => void addUsualToCart(true)} disabled={usualBusy}>
                        {usualBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                        Swap cart
                      </Button>
                    </div>
                  </InlineNote>
                ) : null}
                {usualError ? (
                  <InlineNote tone="danger" className="mt-3 !p-3">
                    <span>{usualError}</span>
                  </InlineNote>
                ) : null}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void addUsualToCart()} disabled={usualBusy}>
                    {usualBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <ShoppingBag className="h-3.5 w-3.5" aria-hidden />}
                    {usualBusy ? "Adding your usual…" : "Add usual to cart"}
                  </Button>
                  <Link href="/genie" className="tg-link text-xs text-muted-strong">
                    Tweak it with Genie
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-5 rounded-xl border border-dashed border-border p-4">
                <p className="text-xs leading-relaxed text-muted">
                  No usual order yet. Place one order with Genie and it will show up here for a one-tap repeat.
                </p>
                <Link href="/genie" className="tg-btn tg-btn-secondary mt-3 text-xs">
                  Talk to Genie
                </Link>
              </div>
            )}

            {memory && memory.favoriteDishes.length > 0 ? (
              <div className="mt-5">
                <p className="text-xs text-muted">Dishes you keep coming back to</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {memory.favoriteDishes.slice(0, 4).map((d) => (
                    <span key={d.dishId} className="rounded-full border border-border bg-elevated/70 px-3 py-1.5 text-[11px] text-cream/85">
                      {d.name}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {memory && memory.mentionedCravings.length > 0 ? (
              <div className="mt-4">
                <p className="text-xs text-muted">Cravings you have mentioned</p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-strong">
                  {memory.mentionedCravings.slice(0, 6).map((c) => `“${c}”`).join(" · ")}
                </p>
              </div>
            ) : null}

            <p className="mt-5 flex items-center gap-2 border-t border-border pt-4 text-[11px] text-muted">
              <Clock className="h-3.5 w-3.5 text-accent" aria-hidden />
              {memory
                ? `Genie has chatted with you ${memory.conversationCount} ${memory.conversationCount === 1 ? "time" : "times"}.`
                : "Your taste memory is warming up."}
            </p>
          </div>
        </section>
      </div>

      {/* Toast */}
      {toast ? (
        <div
          role="status"
          className="tg-pop fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-xl border border-accent/40 bg-elevated px-4 py-3 text-xs text-cream shadow-panel"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/20 text-accent">
            <Check className="h-4 w-4" aria-hidden />
          </span>
          <span className="min-w-0">{toast}</span>
          {!toast.includes("cart") ? null : (
            <button
              type="button"
              onClick={() => {
                setToast(null);
                openCart();
              }}
              className="shrink-0 rounded-full border border-accent/50 px-3 py-1 text-[11px] font-medium text-cream transition-colors hover:bg-accent hover:text-bg"
            >
              View cart
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function WeatherArt({ weather }: { weather: NonNullable<MomentOutput["weather"]> }) {
  const rainy = isRainy(weather);
  const condition = weather.condition.toLowerCase();
  const Icon = /thunder|storm/.test(condition)
    ? CloudLightning
    : rainy
      ? CloudRain
      : /cloud|overcast|mist|fog|haze/.test(condition)
        ? CloudSun
        : !weather.isDay
          ? Moon
          : weather.temperatureC >= 30
            ? Sun
            : Cloud;

  return (
    <div className="flex h-24 w-24 shrink-0 items-center justify-center">
      <Icon className="h-12 w-12 text-cream" strokeWidth={1.5} aria-hidden />
    </div>
  );
}
