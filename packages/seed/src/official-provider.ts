import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { dietFromVegType, parseOpenHours, rupeesToPaise } from "@twiggy/domain";
import { canonicalDishName, imageForCuisine, loadDishImageMap } from "./images";
import type { DishSeed, RestaurantSeed, SeedProvider } from "./types";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Canonicalize dataset allergen labels without merging unrelated categories. */
export function canonicalDatasetAllergen(value: string): string {
  const v = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === "peanuts" || v === "groundnut" || v === "groundnuts") return "peanut";
  if (v === "eggs") return "egg";
  if (v === "milk" || v === "lactose") return "dairy";
  if (v === "soya") return "soy";
  if (v === "tree_nuts" || v === "treenut" || v === "nuts") return "tree_nut";
  return v;
}

function deliveryFeeForBand(priceBand: number): number {
  if (priceBand <= 1) return 1900;
  if (priceBand === 2) return 2900;
  if (priceBand === 3) return 3900;
  return 4900;
}

/**
 * Official Twiggy dataset provider (v1). Reads dataset/twiggy_genie_v1 JSON
 * and maps it into canonical domain seed types. All IDs are preserved.
 */
export class OfficialDatasetProvider implements SeedProvider {
  readonly name = "official-twiggy-genie-v1";
  private restaurants: RestaurantSeed[] | null = null;
  private dishes: DishSeed[] | null = null;

  constructor(private readonly datasetDir: string) {}

  private async loadRestaurants(): Promise<RestaurantSeed[]> {
    if (this.restaurants) return this.restaurants;
    const raw = JSON.parse(
      await readFile(join(this.datasetDir, "restaurants.json"), "utf8"),
    ) as RawRestaurant[];
    const errors: string[] = [];
    const mapped = raw.map((r): RestaurantSeed => {
      if (!r.id || !r.name || !r.city || !r.cuisine) {
        errors.push(`Invalid restaurant record ${r.id ?? "<missing id>"}`);
      }
      if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) {
        errors.push(`Restaurant ${r.id} has invalid coordinates`);
      }
      const hours = parseOpenHours(r.open_hours);
      const priceBand = Number.isFinite(r.price_band) ? Math.round(r.price_band) : 2;
      const image = imageForCuisine(r.cuisine);
      return {
        id: r.id,
        externalId: r.id,
        name: r.name,
        slug: `${r.id.toLowerCase()}-${slugify(r.name)}`,
        description: r.description ?? "",
        cuisine: [r.cuisine],
        city: r.city,
        address: `Demo kitchen, ${r.city} (simulated location)`,
        latitude: r.lat,
        longitude: r.lng,
        rating: Math.max(0, Math.min(5, r.rating)),
        ratingCount: 0,
        priceTier: priceBand,
        status: r.is_open ? "OPEN" : "CLOSED",
        openHours: r.open_hours ?? null,
        opensAt: hours?.opensAt ?? null,
        closesAt: hours?.closesAt ?? null,
        deliveryRadiusKm: 25,
        baseDeliveryFeePaise: deliveryFeeForBand(priceBand),
        minOrderPaise: 0,
        imageUrl: image,
        sourceMetadata: { source: this.name, is_open: r.is_open, open_hours: r.open_hours },
      };
    });
    if (errors.length > 0) throw new Error(`Dataset validation failed:\n${errors.join("\n")}`);
    this.restaurants = mapped;
    return mapped;
  }

  private async loadDishes(): Promise<DishSeed[]> {
    if (this.dishes) return this.dishes;
    const restaurants = await this.loadRestaurants();
    const byId = new Map(restaurants.map((r) => [r.id, r]));
    const raw = JSON.parse(await readFile(join(this.datasetDir, "dishes.json"), "utf8")) as RawDish[];
    const dishImages = loadDishImageMap();
    const errors: string[] = [];
    const mapped = raw.map((d): DishSeed => {
      const restaurant = byId.get(d.restaurant_id);
      const dietType = dietFromVegType(d.veg_type);
      if (!restaurant) errors.push(`Dish ${d.id} references unknown restaurant ${d.restaurant_id}`);
      if (!dietType) errors.push(`Dish ${d.id} has unknown veg_type "${d.veg_type}"`);
      if (!Number.isFinite(d.price) || d.price < 0) errors.push(`Dish ${d.id} has invalid price`);
      if (!Number.isFinite(d.prep_minutes) || d.prep_minutes < 0) {
        errors.push(`Dish ${d.id} has invalid prep_minutes`);
      }
      const allergens = Array.isArray(d.allergens)
        ? Array.from(new Set(d.allergens.map(canonicalDatasetAllergen).filter(Boolean)))
        : [];
      const cuisine = restaurant?.cuisine[0] ?? "Multi-cuisine";
      const dishImage = dishImages.get(canonicalDishName(d.name));
      return {
        id: d.id,
        externalId: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        description: "",
        category: cuisine,
        cuisine,
        dietType: dietType ?? "nonveg",
        isJainFriendly: Boolean(d.jain_friendly) && (dietType ?? "nonveg") === "veg",
        spiceLevel: Math.max(0, Math.min(5, Math.round(d.spice_level ?? 0))),
        allergens,
        // The v1 dataset does not provide may-contain or ingredient data.
        // Keep these empty rather than guessing; the dish's explicit allergen
        // list is the authoritative source for this dataset.
        mayContainAllergens: [],
        ingredients: [],
        pricePaise: rupeesToPaise(d.price),
        prepTimeMinutes: Math.max(0, Math.round(d.prep_minutes)),
        rating: Math.max(0, Math.min(5, d.rating ?? 0)),
        isAvailable: true,
        imageUrl: dishImage?.url ?? imageForCuisine(cuisine),
        sourceMetadata: {
          source: this.name,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          ...(dishImage ? { imageCredit: { title: dishImage.title, source: dishImage.source, pageUrl: dishImage.pageUrl } } : {}),
        },
      };
    });
    if (errors.length > 0) throw new Error(`Dataset validation failed:\n${errors.join("\n")}`);
    this.dishes = mapped;
    return mapped;
  }

  async getRestaurants(): Promise<RestaurantSeed[]> {
    return this.loadRestaurants();
  }

  async getDishes(): Promise<DishSeed[]> {
    return this.loadDishes();
  }
}
