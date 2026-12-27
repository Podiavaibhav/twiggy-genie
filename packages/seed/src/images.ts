import { readFileSync } from "node:fs";

/**
 * Configurable cuisine imagery. Swap these URLs to change the demo art
 * direction without touching data or components.
 */
export const CUISINE_IMAGES: Record<string, string> = {
  "South Indian":
    "https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=1200&q=80",
  Chinese:
    "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=1200&q=80",
  Biryani:
    "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1200&q=80",
  "Street Food":
    "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=1200&q=80",
  Healthy:
    "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80",
  Desserts:
    "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=1200&q=80",
  "North Indian":
    "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=1200&q=80",
  Seafood:
    "https://images.unsplash.com/photo-1559737558-2f5a35f4523b?auto=format&fit=crop&w=1200&q=80",
};

export const DEFAULT_FOOD_IMAGE =
  "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80";

export function imageForCuisine(cuisine: string): string {
  return CUISINE_IMAGES[cuisine] ?? DEFAULT_FOOD_IMAGE;
}

export interface DishImageEntry {
  url: string;
  title: string;
  source: string;
  pageUrl: string;
  query?: string;
}

/**
 * Base dish item name: strips only size/variant suffixes such as
 * "(Regular)", "(Special)", "(Large)" or "(Combo)". Variants of the same
 * item share one photo; different items get different photos.
 */
export function canonicalDishName(name: string): string {
  return name.replace(/\s*\((Regular|Special|Large|Combo)\)\s*$/i, "").trim();
}

let dishImageCache: Map<string, DishImageEntry> | null = null;

/** Loads the per-dish stock image map built by scripts/fetch-dish-images.mjs. */
export function loadDishImageMap(): Map<string, DishImageEntry> {
  if (dishImageCache) return dishImageCache;
  const map = new Map<string, DishImageEntry>();
  try {
    const raw = readFileSync(new URL("../data/dish-images.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { images?: Record<string, DishImageEntry> };
    for (const [name, entry] of Object.entries(parsed.images ?? {})) {
      if (entry?.url) map.set(name, entry);
    }
  } catch {
    // Image map is optional; fall back to cuisine imagery.
  }
  dishImageCache = map;
  return map;
}
