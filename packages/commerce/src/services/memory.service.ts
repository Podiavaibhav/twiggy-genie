import { prisma, type Prisma } from "@twiggy/database";
import type { UserMemoryOutput } from "@twiggy/contracts";
import { listOrders } from "./orders.service";

interface DishFavorite {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  score: number;
}
interface RestaurantFavorite {
  restaurantId: string;
  name: string;
  score: number;
}
interface CuisineFavorite {
  cuisine: string;
  score: number;
}
interface CravingFavorite {
  label: string;
  score: number;
}

const MEMORY_STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "something", "anything", "want", "need", "please",
  "order", "like", "would", "could", "have", "from", "what", "should", "today", "now", "some",
  "kuch", "karo", "chahiye", "mujhe", "abhi", "hai", "ka", "ki", "ke", "me", "mein", "aur", "ek",
  "bhai", "yaar", "please", "suggest", "recommend", "show", "tell", "find", "get", "add", "more",
  "very", "too", "not", "less", "spicy", "cheap", "best", "good", "nice", "food", "eat", "under",
]);

const CRAVING_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "spicy", re: /\b(spicy|teekha|tikha|mirchi|masaledar|fiery)\b/i },
  { label: "sweet / dessert", re: /\b(sweet|dessert|meetha|mithai|rasmalai|gulab jamun|cake|kheer)\b/i },
  { label: "light meal", re: /\b(light|halka|healthy|salad|soup|low oil)\b/i },
  { label: "comfort food", re: /\b(comfort|cheat meal|heavy|biryani|pizza|burger|paneer)\b/i },
  { label: "chai / coffee", re: /\b(chai|tea|coffee|filter coffee)\b/i },
];

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function readArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function upsertScore<T extends { score: number }>(
  list: T[],
  match: (item: T) => boolean,
  create: () => Omit<T, "score">,
  increment = 1,
): void {
  const found = list.find(match);
  if (found) {
    found.score += increment;
  } else {
    list.push({ ...(create() as T), score: increment });
  }
}

/**
 * Learns from each Genie message: matches dishes mentioned in the chat, plus
 * craving keywords. Stored in user_memory_profiles, merged with past orders
 * when read. Never throws into the chat turn.
 */
export async function recordConversationMemory(userId: string, message: string): Promise<void> {
  const normalized = normalizeText(message);
  const tokens = Array.from(
    new Set(
      normalized
        .split(" ")
        .filter((t) => t.length >= 3 && !MEMORY_STOP_WORDS.has(t)),
    ),
  ).slice(0, 8);

  const memory = await prisma.userMemoryProfile.findUnique({ where: { userId } });
  const favoriteDishes = readArray<DishFavorite>(memory?.favoriteDishes);
  const favoriteRestaurants = readArray<RestaurantFavorite>(memory?.favoriteRestaurants);
  const preferredCuisines = readArray<CuisineFavorite>(memory?.preferredCuisines);
  const mentionedCravings = readArray<CravingFavorite>(memory?.mentionedCravings);

  if (tokens.length > 0) {
    const dishes = await prisma.dish.findMany({
      where: {
        isAvailable: true,
        OR: tokens.map((token) => ({ name: { contains: token, mode: "insensitive" as const } })),
      },
      include: { restaurant: true },
      take: 120,
    });

    const scored = dishes
      .map((dish) => {
        const name = normalizeText(dish.name);
        const words = name.split(" ");
        const matched = tokens.filter(
          (token) => words.includes(token) || words.some((w) => w.startsWith(token) || (token.length >= 4 && w.includes(token))),
        );
        return { dish, score: matched.length };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.dish.rating - a.dish.rating || a.dish.id.localeCompare(b.dish.id))
      .slice(0, 3);

    for (const { dish } of scored) {
      upsertScore(
        favoriteDishes,
        (f) => f.dishId === dish.id,
        () => ({
          dishId: dish.id,
          name: dish.name,
          restaurantId: dish.restaurantId,
          restaurantName: dish.restaurant.name,
        }),
      );
      upsertScore(
        favoriteRestaurants,
        (r) => r.restaurantId === dish.restaurantId,
        () => ({ restaurantId: dish.restaurantId, name: dish.restaurant.name }),
      );
      if (dish.cuisine) {
        upsertScore(
          preferredCuisines,
          (c) => c.cuisine.toLowerCase() === dish.cuisine.toLowerCase(),
          () => ({ cuisine: dish.cuisine }),
        );
      }
    }
  }

  for (const { label, re } of CRAVING_PATTERNS) {
    if (re.test(message)) {
      upsertScore(
        mentionedCravings,
        (c) => c.label === label,
        () => ({ label }),
      );
    }
  }

  const topDishes = favoriteDishes.sort((a, b) => b.score - a.score).slice(0, 20);
  const topRestaurants = favoriteRestaurants.sort((a, b) => b.score - a.score).slice(0, 10);
  const topCuisines = preferredCuisines.sort((a, b) => b.score - a.score).slice(0, 10);
  const topCravings = mentionedCravings.sort((a, b) => b.score - a.score).slice(0, 10);

  const data = {
    favoriteDishes: toJson(topDishes),
    favoriteRestaurants: toJson(topRestaurants),
    preferredCuisines: toJson(topCuisines),
    mentionedCravings: toJson(topCravings),
  };

  await prisma.userMemoryProfile.upsert({
    where: { userId },
    create: {
      userId,
      ...data,
      conversationCount: 1,
      lastConversationAt: new Date(),
    },
    update: {
      ...data,
      conversationCount: { increment: 1 },
      lastConversationAt: new Date(),
    },
  });
}

/** Merged view of chat-learned preferences and real past orders. */
export async function getUserMemory(userId: string): Promise<UserMemoryOutput> {
  const memory = await prisma.userMemoryProfile.findUnique({ where: { userId } });
  const favoriteDishes = readArray<DishFavorite>(memory?.favoriteDishes);
  const favoriteRestaurants = readArray<RestaurantFavorite>(memory?.favoriteRestaurants);
  const preferredCuisines = readArray<CuisineFavorite>(memory?.preferredCuisines);
  const mentionedCravings = readArray<CravingFavorite>(memory?.mentionedCravings);

  let orders: Awaited<ReturnType<typeof listOrders>> = [];
  try {
    orders = await listOrders(userId, { limit: 20 });
  } catch {
    orders = [];
  }
  const validOrders = orders.filter((o) => o.status !== "CANCELLED");

  for (const order of validOrders) {
    let orderDishCount = 0;
    for (const item of order.items) {
      orderDishCount += 1;
      upsertScore(
        favoriteDishes,
        (f) => (item.dishId ? f.dishId === item.dishId : f.name === item.dishName),
        () => ({
          dishId: item.dishId ?? `order-item:${item.dishName}`,
          name: item.dishName,
          restaurantId: order.restaurant.restaurantId,
          restaurantName: order.restaurant.name,
        }),
        2,
      );
    }
    if (orderDishCount > 0) {
      upsertScore(
        favoriteRestaurants,
        (r) => r.restaurantId === order.restaurant.restaurantId,
        () => ({ restaurantId: order.restaurant.restaurantId, name: order.restaurant.name }),
        2,
      );
    }
  }

  const dishes = favoriteDishes
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 5);
  const restaurants = favoriteRestaurants
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 3);
  const cuisines = preferredCuisines.sort((a, b) => b.score - a.score).slice(0, 3);
  const cravings = mentionedCravings.sort((a, b) => b.score - a.score).slice(0, 4).map((c) => c.label);

  const lastOrder = validOrders[0];
  const usualOrder = lastOrder
    ? {
        publicOrderNumber: lastOrder.publicOrderNumber,
        restaurantId: lastOrder.restaurant.restaurantId,
        restaurantName: lastOrder.restaurant.name,
        items: lastOrder.items.map((i) => ({
          dishId: i.dishId,
          dishName: i.dishName,
          quantity: i.quantity,
        })),
        total: lastOrder.total,
      }
    : null;

  const summaryParts: string[] = [];
  if (usualOrder) {
    summaryParts.push(
      `Usual order: ${usualOrder.items.map((i) => `${i.quantity} × ${i.dishName}`).join(", ")} from ${usualOrder.restaurantName}`,
    );
  }
  if (dishes.length > 0) summaryParts.push(`Favourite dishes: ${dishes.slice(0, 3).map((d) => d.name).join(", ")}`);
  if (cuisines.length > 0) summaryParts.push(`Preferred cuisines: ${cuisines.map((c) => c.cuisine).join(", ")}`);
  if (cravings.length > 0) summaryParts.push(`Cravings: ${cravings.join(", ")}`);
  const summary =
    summaryParts.length > 0
      ? `${summaryParts.join(". ")}.`
      : "No saved preferences yet. Order or chat with Genie to build taste memory.";

  return {
    favoriteDishes: dishes,
    favoriteRestaurants: restaurants,
    preferredCuisines: cuisines.map((c) => ({ cuisine: c.cuisine, score: c.score })),
    mentionedCravings: cravings,
    conversationCount: memory?.conversationCount ?? 0,
    usualOrder,
    summary,
  };
}
