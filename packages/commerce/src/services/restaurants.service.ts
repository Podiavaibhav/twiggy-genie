import {
  canonicalCityName,
  mergeDiets,
  paiseToRupees,
  publicDishDiet,
  type DietType,
  type EtaBreakdown,
} from "@twiggy/domain";
import { prisma } from "@twiggy/database";
import type {
  DishOutput,
  GetMenuInput,
  GetMenuOutput,
  RestaurantResult,
  SearchRestaurantsInput,
  SearchRestaurantsOutput,
} from "@twiggy/contracts";
import { AppError } from "../errors";
import {
  describeExcludedAllergens,
  dietLabel,
  mergeAllergensForSearch,
  validateDishForUser,
} from "../guardrails";
import type { DishLike, RestaurantLike } from "../types";
import { stripHtml } from "../utils";
import {
  checkRestaurantOrderable,
  computeDishEta,
  isRestaurantOpenNow,
} from "./delivery.service";
import { getProfileRecord } from "./profile.service";

const STOP_WORDS = new Set([
  "a", "an", "the", "i", "im", "me", "my", "we", "us", "want", "would", "like", "need",
  "please", "order", "get", "find", "something", "some", "for", "of", "and", "or", "with",
  "without", "no", "to", "it", "that", "this", "am", "is", "are", "under", "below",
  "within", "around", "budget", "rupees", "rs", "inr", "veg", "vegetarian", "nonveg",
  "non", "jain", "egg", "eggetarian", "food", "spicy", "less", "mild", "minutes", "min",
  "arrives", "arrive", "by", "deliver", "delivery", "fast", "quick", "recommend",
  "whatever", "they", "from", "at", "near", "nearby", "today", "now", "can", "you",
  "could", "suggest", "option", "options", "nice", "good", "best", "one", "two", "three",
  "four", "five", "ten", "office", "lunch", "dinner", "breakfast", "snack", "meal",
  "something", "anything", "yes", "ok", "okay",
]);

function tokenize(query: string | undefined): string[] {
  if (!query) return [];
  const cleaned = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
  const unique = Array.from(new Set(cleaned));
  // Pure numeric tokens (e.g. the "7" in "Spice House 7") are only meaningful
  // when the query contains nothing else; otherwise they match unrelated names.
  const withoutNumbers = unique.filter((t) => !/^\d+$/.test(t));
  if (withoutNumbers.length > 0) return withoutNumbers;
  return unique;
}

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenScore(tokens: string[], text: string): number {
  if (tokens.length === 0) return 0;
  const words = norm(text).split(" ").filter(Boolean);
  const matched = tokens.filter((t) => {
    if (/^\d+$/.test(t)) return words.includes(t);
    return words.some((w) => w === t || w.startsWith(t) || (t.length >= 4 && w.includes(t)));
  }).length;
  return matched / tokens.length;
}

export function serializeDish(
  dish: DishLike,
  etaMinutes: number | null,
): DishOutput {
  return {
    dishId: dish.id,
    restaurantId: dish.restaurantId ?? "",
    name: dish.name,
    description: stripHtml(dish.description ?? ""),
    category: dish.category ?? "",
    cuisine: dish.cuisine ?? "",
    diet: publicDishDiet(dish.dietType as "veg" | "egg" | "nonveg"),
    isJainFriendly: dish.isJainFriendly,
    spiceLevel: Math.max(0, Math.min(5, dish.spiceLevel)),
    allergens: dish.allergens,
    mayContainAllergens: dish.mayContainAllergens,
    ingredients: dish.ingredients ?? [],
    price: paiseToRupees(dish.pricePaise),
    prepMinutes: dish.prepTimeMinutes,
    rating: dish.rating,
    isAvailable: dish.isAvailable,
    imageUrl: dish.imageUrl ?? "",
    etaMinutes,
  };
}

type RestaurantWithDishes = Awaited<
  ReturnType<typeof prisma.restaurant.findFirst<{ include: { dishes: true } }>>
>;

function restaurantToLike(r: NonNullable<RestaurantWithDishes>): RestaurantLike {
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    latitude: r.latitude,
    longitude: r.longitude,
    status: r.status,
    openHours: r.openHours,
    deliveryRadiusKm: r.deliveryRadiusKm,
    baseDeliveryFeePaise: r.baseDeliveryFeePaise,
    minOrderPaise: r.minOrderPaise,
    cuisine: r.cuisine,
    rating: r.rating,
    priceTier: r.priceTier,
    description: r.description,
    imageUrl: r.imageUrl,
    address: r.address,
  };
}

export async function searchRestaurants(params: {
  userId: string;
  input: SearchRestaurantsInput;
  sort?: "relevance" | "rating" | "eta" | "price";
}): Promise<SearchRestaurantsOutput> {
  const { userId, input } = params;
  const sort = params.sort ?? "relevance";
  const profile = await getProfileRecord(userId);

  const city = canonicalCityName(input.city ?? profile.city);
  const effectiveDiet: DietType = mergeDiets(profile.diet, input.diet ?? null);
  const excludedAllergens = mergeAllergensForSearch(profile.allergens, input.excludeAllergens);
  const budgetLimitPaise =
    input.maxTotalBudget !== undefined ? Math.round(input.maxTotalBudget * 100) : profile.defaultBudgetPaise;
  const maxPricePaise = input.maxPrice !== undefined ? Math.round(input.maxPrice * 100) : null;
  const includeClosed = input.openNow === false;
  const tokens = tokenize(input.query);
  const cuisines = input.cuisine?.map((c) => c.trim().toLowerCase()).filter(Boolean) ?? [];
  const limit = Math.max(1, Math.min(20, input.limit ?? 10));

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: city, mode: "insensitive" },
      ...(includeClosed ? {} : { status: "OPEN" }),
    },
    include: { dishes: true },
  });

  const results: Array<RestaurantResult & { _score: number; _minPrice: number }> = [];
  let excludedCount = 0;
  const now = new Date();

  for (const r of restaurants) {
    const like = restaurantToLike(r);
    const orderableNow = isRestaurantOpenNow(r, now);
    if (!includeClosed && !orderableNow) {
      excludedCount += 1;
      continue;
    }
    if (cuisines.length > 0) {
      const rCuisines = r.cuisine.map((c) => c.toLowerCase());
      if (!cuisines.some((c) => rCuisines.some((rc) => rc === c || rc.includes(c) || c.includes(rc)))) {
        excludedCount += 1;
        continue;
      }
    }
    if (input.minRating !== undefined && r.rating < input.minRating) {
      excludedCount += 1;
      continue;
    }
    if (!includeClosed && input.openNow !== false && (!orderableNow || r.status !== "OPEN")) {
      excludedCount += 1;
      continue;
    }

    const restaurantText = `${r.name} ${r.cuisine.join(" ")}`;
    const restScore = tokenScore(tokens, restaurantText);
    const deliveryFeePaise = r.baseDeliveryFeePaise;

    interface Candidate {
      dish: (typeof r.dishes)[number];
      dishScore: number;
      eta: EtaBreakdown;
    }
    const candidates: Candidate[] = [];

    for (const dish of r.dishes) {
      if (!dish.isAvailable) continue;
      if (maxPricePaise !== null && dish.pricePaise > maxPricePaise) continue;
      if (input.spiceLevel !== undefined && dish.spiceLevel < input.spiceLevel) continue;
      if (input.maxSpiceLevel !== undefined && dish.spiceLevel > input.maxSpiceLevel) continue;
      if (budgetLimitPaise !== null && dish.pricePaise + deliveryFeePaise > budgetLimitPaise) continue;

      const eta = computeDishEta(r, dish.prepTimeMinutes, profile);
      if (input.maxEtaMinutes !== undefined && eta.etaMinutes > input.maxEtaMinutes) continue;

      const safety = validateDishForUser(
        { diet: effectiveDiet, allergens: excludedAllergens },
        dish,
      );
      if (!safety.allowed) continue;

      const dishText = `${dish.name} ${dish.category} ${dish.cuisine}`;
      const dishScore = tokenScore(tokens, dishText);
      if (tokens.length > 0 && dishScore === 0 && restScore === 0) continue;

      candidates.push({ dish, dishScore, eta });
    }

    if (candidates.length === 0) {
      excludedCount += 1;
      continue;
    }

    const dishMatched = candidates.filter((c) => c.dishScore > 0);
    let selected = tokens.length > 0 && dishMatched.length > 0 ? dishMatched : candidates;

    selected = [...selected].sort((a, b) => {
      if (b.dishScore !== a.dishScore) return b.dishScore - a.dishScore;
      if (a.dish.pricePaise !== b.dish.pricePaise) return a.dish.pricePaise - b.dish.pricePaise;
      if (b.dish.rating !== a.dish.rating) return b.dish.rating - a.dish.rating;
      return a.dish.id.localeCompare(b.dish.id);
    });

    const top = selected.slice(0, 5);
    const etaMinutes = Math.min(...top.map((c) => c.eta.etaMinutes));
    const maxDishScore = Math.max(...top.map((c) => c.dishScore));
    const score = 0.65 * maxDishScore + 0.25 * restScore + 0.1 * (r.rating / 5);

    const labels: string[] = [dietLabel(effectiveDiet)];
    if (excludedAllergens.length > 0) labels.push(describeExcludedAllergens(excludedAllergens));
    if (budgetLimitPaise !== null) labels.push(`under ₹${paiseToRupees(budgetLimitPaise)}`);
    if (input.maxEtaMinutes !== undefined) labels.push(`ETA under ${input.maxEtaMinutes} min`);
    if (input.minRating !== undefined) labels.push(`rating ${input.minRating}+`);
    if (input.spiceLevel !== undefined) labels.push(`spice level ${input.spiceLevel}+`);
    if (input.maxSpiceLevel !== undefined) labels.push(`spice level ≤ ${input.maxSpiceLevel}`);
    if (cuisines.length > 0) labels.push(`cuisine: ${input.cuisine?.join(", ")}`);
    if (input.query) labels.push(`matches "${stripHtml(input.query)}"`);

    results.push({
      restaurantId: r.id,
      name: r.name,
      cuisines: r.cuisine,
      city: r.city,
      description: stripHtml(r.description),
      rating: r.rating,
      priceTier: r.priceTier,
      isOpen: orderableNow,
      etaMinutes,
      deliveryFee: paiseToRupees(deliveryFeePaise),
      imageUrl: r.imageUrl,
      matchingDishes: top.map((c) => ({
        dishId: c.dish.id,
        restaurantId: r.id,
        name: c.dish.name,
        price: paiseToRupees(c.dish.pricePaise),
        diet: publicDishDiet(c.dish.dietType as "veg" | "egg" | "nonveg"),
        spiceLevel: c.dish.spiceLevel,
        allergens: c.dish.allergens,
        mayContainAllergens: c.dish.mayContainAllergens,
        isJainFriendly: c.dish.isJainFriendly,
        prepMinutes: c.dish.prepTimeMinutes,
        rating: c.dish.rating,
        etaMinutes: c.eta.etaMinutes,
        isAvailable: c.dish.isAvailable,
      })),
      matchedConstraints: labels,
      _score: score,
      _minPrice: Math.min(...top.map((c) => c.dish.pricePaise)),
    });
  }

  results.sort((a, b) => {
    if (sort === "rating") {
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.restaurantId.localeCompare(b.restaurantId);
    }
    if (sort === "eta") {
      if (a.etaMinutes !== b.etaMinutes) return a.etaMinutes - b.etaMinutes;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.restaurantId.localeCompare(b.restaurantId);
    }
    if (sort === "price") {
      if (a._minPrice !== b._minPrice) return a._minPrice - b._minPrice;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.restaurantId.localeCompare(b.restaurantId);
    }
    if (b._score !== a._score) return b._score - a._score;
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (a.etaMinutes !== b.etaMinutes) return a.etaMinutes - b.etaMinutes;
    return a.restaurantId.localeCompare(b.restaurantId);
  });

  const sliced = results.slice(0, limit).map(({ _score, _minPrice, ...rest }) => rest);

  return {
    restaurants: sliced,
    count: sliced.length,
    appliedConstraints: {
      city,
      diet: effectiveDiet,
      excludedAllergens,
      maxTotalBudget: budgetLimitPaise === null ? null : paiseToRupees(budgetLimitPaise),
      maxPrice: input.maxPrice ?? null,
      maxEtaMinutes: input.maxEtaMinutes ?? null,
      minRating: input.minRating ?? null,
      spiceLevel: input.spiceLevel ?? null,
      query: input.query ?? null,
    },
    excludedCount,
  };
}

export async function getMenu(params: {
  userId: string;
  input: GetMenuInput;
}): Promise<GetMenuOutput> {
  const { userId, input } = params;
  const profile = await getProfileRecord(userId);
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: input.restaurantId },
    include: { dishes: { orderBy: [{ category: "asc" }, { name: "asc" }, { id: "asc" }] } },
  });
  if (!restaurant) throw new AppError("NOT_FOUND", "Restaurant not found.");

  const effectiveDiet = mergeDiets(profile.diet, input.diet ?? null);
  const excludedAllergens = mergeAllergensForSearch(profile.allergens, input.excludeAllergens);
  const includeUnavailable = input.includeUnavailable === true;

  const filtered = restaurant.dishes.filter((dish) => {
    if (!includeUnavailable && !dish.isAvailable) return false;
    if (input.category && dish.category.toLowerCase() !== input.category.trim().toLowerCase()) {
      return false;
    }
    return validateDishForUser({ diet: effectiveDiet, allergens: excludedAllergens }, dish).allowed;
  });

  const categories = Array.from(new Set(filtered.map((d) => d.category).filter(Boolean))).sort();
  const dishes = filtered.map((dish) =>
    serializeDish(dish, computeDishEta(restaurant, dish.prepTimeMinutes, profile).etaMinutes),
  );

  const availableDishes = restaurant.dishes.filter((d) => d.isAvailable);
  const minPrep =
    availableDishes.length > 0
      ? Math.min(...availableDishes.map((d) => d.prepTimeMinutes))
      : 0;
  const eta = availableDishes.length > 0 ? computeDishEta(restaurant, minPrep, profile).etaMinutes : 0;
  const open = isRestaurantOpenNow(restaurant);

  return {
    restaurant: {
      restaurantId: restaurant.id,
      name: restaurant.name,
      cuisines: restaurant.cuisine,
      city: restaurant.city,
      address: restaurant.address,
      description: stripHtml(restaurant.description),
      rating: restaurant.rating,
      priceTier: restaurant.priceTier,
      isOpen: open,
      status: restaurant.status,
      openHours: restaurant.openHours,
      etaMinutes: eta,
      deliveryFee: paiseToRupees(restaurant.baseDeliveryFeePaise),
      imageUrl: restaurant.imageUrl,
    },
    categories,
    dishes,
    appliedConstraints: { diet: effectiveDiet, excludedAllergens },
  };
}

export async function getRestaurantDetail(params: {
  userId: string;
  restaurantId: string;
}): Promise<GetMenuOutput & { orderability: { orderable: boolean; isOpen: boolean; reasons: string[] } }> {
  const menu = await getMenu({
    userId: params.userId,
    input: { restaurantId: params.restaurantId, includeUnavailable: true },
  });
  const profile = await getProfileRecord(params.userId);
  const restaurant = await prisma.restaurant.findUnique({ where: { id: params.restaurantId } });
  if (!restaurant) throw new AppError("NOT_FOUND", "Restaurant not found.");
  const orderability = checkRestaurantOrderable(
    {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      latitude: restaurant.latitude,
      longitude: restaurant.longitude,
      status: restaurant.status,
      openHours: restaurant.openHours,
      deliveryRadiusKm: restaurant.deliveryRadiusKm,
      baseDeliveryFeePaise: restaurant.baseDeliveryFeePaise,
    },
    profile,
  );
  return {
    ...menu,
    orderability: { orderable: orderability.orderable, isOpen: orderability.isOpen, reasons: orderability.reasons },
  };
}

export interface FeaturedRestaurant {
  restaurantId: string;
  name: string;
  cuisines: string[];
  city: string;
  description: string;
  rating: number;
  priceTier: number;
  imageUrl: string;
  isOpen: boolean;
}

/**
 * Public, profile-independent discovery data for the landing page. Only open
 * restaurants are returned and the list is spread across cities for variety.
 */
export async function getFeaturedRestaurants(limit = 6): Promise<{ restaurants: FeaturedRestaurant[]; count: number }> {
  const max = Math.max(1, Math.min(12, limit));
  const rows = await prisma.restaurant.findMany({
    where: { status: "OPEN" },
    orderBy: [{ rating: "desc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      cuisine: true,
      city: true,
      description: true,
      rating: true,
      priceTier: true,
      imageUrl: true,
      status: true,
    },
  });
  const picked: typeof rows = [];
  const seenCities = new Set<string>();
  for (const r of rows) {
    if (seenCities.has(r.city)) continue;
    picked.push(r);
    seenCities.add(r.city);
    if (picked.length >= max) break;
  }
  for (const r of rows) {
    if (picked.length >= max) break;
    if (!picked.includes(r)) picked.push(r);
  }
  const restaurants = picked.map((r) => ({
    restaurantId: r.id,
    name: r.name,
    cuisines: r.cuisine,
    city: r.city,
    description: stripHtml(r.description),
    rating: r.rating,
    priceTier: r.priceTier,
    imageUrl: r.imageUrl,
    isOpen: r.status === "OPEN",
  }));
  return { restaurants, count: restaurants.length };
}

export async function getDishDetail(params: { userId: string; dishId: string }) {
  const { userId, dishId } = params;
  const profile = await getProfileRecord(userId);
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });
  if (!dish) throw new AppError("NOT_FOUND", "Dish not found.");
  const safety = validateDishForUser(profile, dish);
  const eta = computeDishEta(dish.restaurant, dish.prepTimeMinutes, profile);
  const orderability = checkRestaurantOrderable(
    {
      id: dish.restaurant.id,
      name: dish.restaurant.name,
      city: dish.restaurant.city,
      latitude: dish.restaurant.latitude,
      longitude: dish.restaurant.longitude,
      status: dish.restaurant.status,
      openHours: dish.restaurant.openHours,
      deliveryRadiusKm: dish.restaurant.deliveryRadiusKm,
      baseDeliveryFeePaise: dish.restaurant.baseDeliveryFeePaise,
    },
    profile,
  );
  return {
    dish: serializeDish(dish, eta.etaMinutes),
    restaurant: {
      restaurantId: dish.restaurant.id,
      name: dish.restaurant.name,
      cuisines: dish.restaurant.cuisine,
      city: dish.restaurant.city,
      isOpen: isRestaurantOpenNow(dish.restaurant),
      deliveryFee: paiseToRupees(dish.restaurant.baseDeliveryFeePaise),
      imageUrl: dish.restaurant.imageUrl,
    },
    etaBreakdown: eta,
    safety: {
      allowed: safety.allowed,
      code: safety.code,
      reason: safety.reason,
      message: safety.message,
      conflicts: safety.conflicts,
    },
    orderable: orderability.orderable && dish.isAvailable && safety.allowed,
  };
}
