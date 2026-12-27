"use client";

import * as React from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import type { ProfileOutput, RestaurantResult, SearchRestaurantsOutput } from "@twiggy/contracts";
import { api, apiMessage } from "@/lib/client";
import {
  allergenLabel,
  cn,
  CUISINE_LIST,
  DIET_LABELS,
  inr,
  priceTier,
} from "@/lib/utils";
import { Badge, Button, DietBadge, EmptyState, FoodImage, InlineNote, Rating, Skeleton } from "@/components/ui";

interface Filters {
  query: string;
  cuisine: string;
  sort: "relevance" | "rating" | "eta" | "price";
  minRating: string;
  maxPrice: string;
  maxEta: string;
  includeClosed: boolean;
}

export function DiscoveryView({
  profile,
  initialCuisine = "",
}: {
  profile: ProfileOutput;
  initialCuisine?: string;
}) {
  const [queryInput, setQueryInput] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [filters, setFilters] = React.useState<Filters>({
    query: "",
    cuisine: CUISINE_LIST.includes(initialCuisine as (typeof CUISINE_LIST)[number]) ? initialCuisine : "",
    sort: "relevance",
    minRating: "",
    maxPrice: "",
    maxEta: "",
    includeClosed: false,
  });

  React.useEffect(() => {
    const t = setTimeout(() => setQuery(queryInput.trim()), 300);
    return () => clearTimeout(t);
  }, [queryInput]);

  React.useEffect(() => {
    setFilters((prev) => ({ ...prev, query }));
  }, [query]);

  const params = React.useMemo(() => {
    const p = new URLSearchParams();
    p.set("limit", "20");
    p.set("sort", filters.sort);
    if (filters.query) p.set("query", filters.query);
    if (filters.cuisine) p.set("cuisine", filters.cuisine);
    if (filters.minRating) p.set("minRating", filters.minRating);
    if (filters.maxPrice) p.set("maxPrice", filters.maxPrice);
    if (filters.maxEta) p.set("maxEta", filters.maxEta);
    if (filters.includeClosed) p.set("openNow", "false");
    return p.toString();
  }, [filters]);

  const results = useQuery({
    queryKey: ["restaurants", params],
    queryFn: () => api<SearchRestaurantsOutput>(`/restaurants?${params}`),
    placeholderData: keepPreviousData,
  });

  const activeFilterCount = [
    filters.cuisine,
    filters.minRating,
    filters.maxPrice,
    filters.maxEta,
    filters.includeClosed ? "closed" : "",
  ].filter(Boolean).length;

  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  function clearFilters() {
    setQueryInput("");
    setQuery("");
    setFilters({
      query: "",
      cuisine: "",
      sort: "relevance",
      minRating: "",
      maxPrice: "",
      maxEta: "",
      includeClosed: false,
    });
  }

  return (
    <div className="mx-auto w-full max-w-content px-5 py-10 md:px-8 md:py-14 lg:px-12">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-center">
        <div className="max-w-3xl">
          <p className="tg-eyebrow flex items-center gap-2">
            <MapPin className="h-4 w-4 text-muted" aria-hidden />
            {profile.city}
          </p>
          <h1 className="mt-3 font-editorial text-4xl leading-[1.05] text-cream sm:text-5xl">
            Kitchens that fit your profile
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-strong">
            Search dishes, cuisines or kitchens delivering in {profile.city}. Every result is already filtered for your
            diet, allergens and budget.
          </p>
        </div>

        {/* Live search panel */}
        <div className="hidden lg:block" aria-hidden="true">
          <div className="rounded-panel border border-border bg-elevated/50 p-6">
            <p className="tg-eyebrow flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              Searching for
            </p>
            <div className="relative mt-3 h-11 overflow-hidden font-editorial text-3xl leading-none text-cream">
              {["dosa", "biryani", "paneer", "chaat"].map((word, i) => (
                <span
                  key={word}
                  className="tg-scan-word absolute inset-x-0 top-0"
                  style={{ animationDelay: `${i * 3}s` }}
                >
                  {word}
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted">Dishes and kitchens around {profile.city}</p>

            <ul className="mt-5 space-y-2 border-t border-border pt-4 text-xs">
              <li className="flex items-center justify-between gap-3">
                <span className="text-muted">Diet</span>
                <span className="text-cream/90">{DIET_LABELS[profile.diet] ?? profile.diet}</span>
              </li>
              <li className="flex items-center justify-between gap-3">
                <span className="text-muted">Allergens</span>
                <span className="truncate text-cream/90">
                  {profile.allergens.length > 0
                    ? `No ${profile.allergens.map((a) => allergenLabel(a).toLowerCase()).join(", ")}`
                    : "None set"}
                </span>
              </li>
              <li className="flex items-center justify-between gap-3">
                <span className="text-muted">Budget</span>
                <span className="text-cream/90">{inr(profile.budget)}</span>
              </li>
            </ul>

            <div className="mt-5 h-px w-full overflow-hidden bg-border">
              <span className="tg-scan-bar block h-full w-full bg-accent" />
            </div>
          </div>
        </div>
      </div>

      {/* Profile safety strip */}
      <div className="mt-7 flex flex-wrap items-center gap-2 text-[11px]">
        <Badge tone="accent">{DIET_LABELS[profile.diet] ?? profile.diet}</Badge>
        {profile.allergens.length > 0 ? (
          profile.allergens.map((a) => (
            <Badge key={a} tone="neutral">
              No {allergenLabel(a).toLowerCase()}
            </Badge>
          ))
        ) : (
          <Badge tone="neutral">No allergens selected</Badge>
        )}
        <Badge tone="neutral">Budget {inr(profile.budget)}</Badge>
        <Link href="/profile" className="tg-link ml-1 text-[11px] text-muted-strong">
          Edit profile
        </Link>
      </div>

      {/* Search + filters */}
      <div className="mt-7 space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Search dishes, cuisines or kitchens"
            aria-label="Search restaurants and dishes"
            className="tg-input !rounded-lg !py-3.5 !pl-11 !pr-10 text-sm"
          />
          {queryInput ? (
            <button
              type="button"
              onClick={() => setQueryInput("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-cream"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
        </div>

        <div className="tg-scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Cuisine filters">
          <button
            type="button"
            aria-pressed={filters.cuisine === ""}
            onClick={() => update("cuisine", "")}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-xs transition-colors",
              filters.cuisine === ""
                ? "border-accent bg-accent/15 text-accent"
                : "border-border text-muted-strong hover:border-border-strong hover:text-cream",
            )}
          >
            All cuisines
          </button>
          {CUISINE_LIST.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={filters.cuisine === c}
              onClick={() => update("cuisine", filters.cuisine === c ? "" : c)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-xs transition-colors",
                filters.cuisine === c
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border text-muted-strong hover:border-border-strong hover:text-cream",
              )}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg border border-border bg-elevated/60 p-3.5">
          <span className="flex items-center gap-1.5 pb-1 text-xs text-muted">
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            Filters
          </span>
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Sort
            <select
              value={filters.sort}
              onChange={(e) => update("sort", e.target.value as Filters["sort"])}
              className="tg-input !w-auto !py-1.5 text-xs"
            >
              <option value="relevance">Relevance</option>
              <option value="rating">Top rated</option>
              <option value="eta">Fastest</option>
              <option value="price">Lowest price</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Rating
            <select
              value={filters.minRating}
              onChange={(e) => update("minRating", e.target.value)}
              className="tg-input !w-auto !py-1.5 text-xs"
            >
              <option value="">Any</option>
              <option value="4">4.0+</option>
              <option value="4.5">4.5+</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Max dish price
            <select
              value={filters.maxPrice}
              onChange={(e) => update("maxPrice", e.target.value)}
              className="tg-input !w-auto !py-1.5 text-xs"
            >
              <option value="">Any</option>
              <option value="150">Up to ₹150</option>
              <option value="250">Up to ₹250</option>
              <option value="400">Up to ₹400</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Delivery time
            <select
              value={filters.maxEta}
              onChange={(e) => update("maxEta", e.target.value)}
              className="tg-input !w-auto !py-1.5 text-xs"
            >
              <option value="">Any</option>
              <option value="30">Under 30 min</option>
              <option value="45">Under 45 min</option>
              <option value="60">Under 60 min</option>
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-muted-strong">
            <input
              type="checkbox"
              checked={filters.includeClosed}
              onChange={(e) => update("includeClosed", e.target.checked)}
              className="h-3.5 w-3.5 accent-[#b9803a]"
            />
            Include closed kitchens
          </label>
          {activeFilterCount > 0 ? (
            <button type="button" onClick={clearFilters} className="ml-auto pb-1.5 text-xs text-accent underline-offset-2 hover:underline">
              Clear {activeFilterCount} filter{activeFilterCount === 1 ? "" : "s"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Results */}
      <div className="mt-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <p className="text-sm text-muted-strong" aria-live="polite">
            {results.data
              ? `${results.data.count} kitchen${results.data.count === 1 ? "" : "s"} match your profile`
              : "Finding kitchens…"}
          </p>
          {results.data && results.data.appliedConstraints.maxTotalBudget !== null ? (
            <p className="text-[11px] text-muted">
              Dishes shown fit your {inr(results.data.appliedConstraints.maxTotalBudget)} budget including delivery fee.
            </p>
          ) : null}
        </div>

        {results.isPending ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="tg-card overflow-hidden">
                <Skeleton className="aspect-[16/10] w-full rounded-none" />
                <div className="space-y-3 p-5">
                  <Skeleton className="h-6 w-2/3" />
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : results.isError ? (
          <InlineNote tone="danger" className="!p-4">
            <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
              <span>{apiMessage(results.error)}</span>
              <Button variant="secondary" size="sm" onClick={() => void results.refetch()}>
                Try again
              </Button>
            </div>
          </InlineNote>
        ) : results.data.restaurants.length === 0 ? (
          <EmptyState
            icon={<Search className="h-7 w-7" aria-hidden />}
            title="No kitchens fit those filters"
            description="Try widening your budget or delivery time, choosing another cuisine, or searching for something else. We will not relax your diet or allergen rules."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
            {results.data.restaurants.map((r) => (
              <RestaurantCard key={r.restaurantId} r={r} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function RestaurantCard({ r }: { r: RestaurantResult }) {
  const inner = (
    <>
      <div className="relative overflow-hidden rounded-lg border border-border">
        <FoodImage
          src={r.imageUrl}
          alt={`${r.name} — ${r.cuisines.join(", ")}`}
          className="aspect-[16/10] w-full"
        />
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 to-transparent" aria-hidden />
        <span
          className={cn(
            "absolute left-3 top-3 rounded-md border px-2.5 py-1 text-[11px] font-medium backdrop-blur",
            r.isOpen
              ? "border-success/40 bg-black/50 text-[#b9d3b1]"
              : "border-danger/40 bg-black/60 text-[#e4a99d]",
          )}
        >
          {r.isOpen ? "Open now" : "Closed"}
        </span>
        <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-1 backdrop-blur">
          <Rating value={r.rating} />
        </span>
      </div>
      <div className="mt-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-editorial text-2xl leading-tight text-cream transition-colors group-hover:text-accent">
              {r.name}
            </h2>
            <p className="mt-1 text-xs text-muted-strong">
              {r.cuisines.join(" · ")} <span className="text-muted">· {priceTier(r.priceTier)}</span>
            </p>
          </div>
          {r.isOpen ? (
            <ArrowRight
              className="mt-1.5 h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1"
              aria-hidden
            />
          ) : null}
        </div>
        <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-strong">
          <span>{r.city}</span>
          <span aria-hidden>·</span>
          <span>{r.etaMinutes} min</span>
          <span aria-hidden>·</span>
          <span>{r.deliveryFee === 0 ? "Free delivery" : `${inr(r.deliveryFee)} delivery`}</span>
        </p>
        {r.description ? (
          <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted">{r.description}</p>
        ) : null}

        {r.matchingDishes.length > 0 ? (
          <ul className="mt-3.5 space-y-1.5 rounded-lg border border-border bg-elevated/70 p-3">
            {r.matchingDishes.slice(0, 3).map((d) => (
              <li key={d.dishId} className="flex items-center justify-between gap-3 text-xs">
                <span className="flex min-w-0 items-center gap-2">
                  <DietBadge diet={d.diet} />
                  <span className="truncate text-cream/90">{d.name}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-strong">{inr(d.price)}</span>
              </li>
            ))}
            {r.matchingDishes.length > 3 ? (
              <li className="pt-0.5 text-[11px] text-accent">+ {r.matchingDishes.length - 3} more safe matches</li>
            ) : null}
          </ul>
        ) : null}

        <div className="mt-3.5 text-xs">
          {r.isOpen ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-cream group-hover:text-accent">
              View menu <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </span>
          ) : (
            <span className="text-muted">Closed right now — menu unavailable to order</span>
          )}
        </div>
      </div>
    </>
  );

  if (!r.isOpen) {
    return (
      <article className="group block cursor-not-allowed opacity-70" aria-disabled="true">
        {inner}
      </article>
    );
  }

  return (
    <article className="group">
      <Link href={`/restaurants/${r.restaurantId}`} className="block focus-visible:outline-none" aria-label={`View ${r.name} menu`}>
        {inner}
      </Link>
    </article>
  );
}
