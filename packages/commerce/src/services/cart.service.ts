import { mergeDiets, paiseToRupees, publicDishDiet } from "@twiggy/domain";
import { prisma, type DbClient } from "@twiggy/database";
import type { AddToCartInput, CartOutput } from "@twiggy/contracts";
import { AppError } from "../errors";
import { buildSafetySummary, validateDishForUser } from "../guardrails";
import { isUuid } from "../utils";
import {
  checkRestaurantOrderable,
  computeDishEta,
  isRestaurantOpenNow,
} from "./delivery.service";
import { getProfileRecord } from "./profile.service";

export const cartInclude = {
  items: { include: { dish: true }, orderBy: { createdAt: "asc" as const } },
  restaurant: true,
} as const;

export type CartRecord = Awaited<
  ReturnType<typeof prisma.cart.findFirst<{ include: typeof cartInclude }>>
>;

export function emptyCartView(budgetPaise: number, cartId: string | null = null, version = 0): CartOutput {
  return {
    cartId,
    version,
    restaurant: null,
    items: [],
    subtotal: 0,
    deliveryFee: 0,
    taxes: 0,
    total: 0,
    currency: "INR",
    etaMinutes: null,
    etaBreakdown: null,
    budget: paiseToRupees(budgetPaise),
    safety: {
      dietValid: true,
      allergensValid: true,
      restaurantOpen: true,
      budgetValid: true,
      issues: [],
    },
    isEmpty: true,
  };
}

async function getActiveCartRecord(userId: string, client: DbClient = prisma) {
  return client.cart.findFirst({
    where: { userId, status: "ACTIVE" },
    include: cartInclude,
  });
}

function totalsFor(
  items: Array<{ lineTotalPaise: number }>,
  deliveryFeePaise: number,
): { subtotalPaise: number; deliveryFeePaise: number; taxPaise: number; totalPaise: number } {
  const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
  const fee = items.length > 0 ? deliveryFeePaise : 0;
  return {
    subtotalPaise,
    deliveryFeePaise: fee,
    taxPaise: 0,
    totalPaise: subtotalPaise + fee,
  };
}

async function invalidateConfirmations(client: DbClient, cartId: string): Promise<void> {
  await client.orderConfirmation.updateMany({
    where: { cartId, status: "PENDING" },
    data: { status: "INVALIDATED" },
  });
}

export async function getCartView(userId: string, client: DbClient = prisma): Promise<CartOutput> {
  const profile = await getProfileRecord(userId, client);
  const cart = await getActiveCartRecord(userId, client);
  if (!cart || cart.items.length === 0) {
    return emptyCartView(profile.defaultBudgetPaise, cart?.id ?? null, cart?.version ?? 0);
  }

  const items = cart.items.map((item) => ({
    itemId: item.id,
    dishId: item.dishId,
    name: item.dish.name,
    quantity: item.quantity,
    unitPrice: paiseToRupees(item.unitPricePaise),
    lineTotal: paiseToRupees(item.lineTotalPaise),
    diet: publicDishDiet(item.dish.dietType as "veg" | "egg" | "nonveg"),
    allergens: item.dish.allergens,
    imageUrl: item.dish.imageUrl,
    isAvailable: item.dish.isAvailable,
  }));

  const orderability = checkRestaurantOrderable(cart.restaurant, profile);
  const etas = cart.items.map((item) =>
    computeDishEta(cart.restaurant, item.dish.prepTimeMinutes, profile),
  );
  const etaBreakdown =
    etas.length > 0
      ? etas.reduce((best, cur) => (cur.etaMinutes > best.etaMinutes ? cur : best), etas[0]!)
      : null;

  const safety = buildSafetySummary(
    profile,
    cart.items.map((i) => ({ dish: i.dish })),
    {
      restaurantOpen: orderability.isOpen,
      totalPaise: cart.totalPaise,
      budgetLimitPaise: profile.defaultBudgetPaise,
    },
  );
  if (!orderability.orderable && orderability.reasons.includes("OUT_OF_DELIVERY_RANGE")) {
    safety.issues.push("This restaurant is outside your delivery range.");
  }
  for (const item of cart.items) {
    if (!item.dish.isAvailable) {
      safety.issues.push(`${item.dish.name} is currently unavailable.`);
    }
  }

  return {
    cartId: cart.id,
    version: cart.version,
    restaurant: {
      restaurantId: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
    },
    items,
    subtotal: paiseToRupees(cart.subtotalPaise),
    deliveryFee: paiseToRupees(cart.deliveryFeePaise),
    taxes: paiseToRupees(cart.taxPaise),
    total: paiseToRupees(cart.totalPaise),
    currency: "INR",
    etaMinutes: etaBreakdown?.etaMinutes ?? null,
    etaBreakdown,
    budget: paiseToRupees(profile.defaultBudgetPaise),
    safety,
    isEmpty: false,
  };
}

export async function addToCart(params: {
  userId: string;
  input: AddToCartInput;
}): Promise<CartOutput> {
  const { userId, input } = params;
  const profile = await getProfileRecord(userId);
  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish) throw new AppError("NOT_FOUND", "Dish not found.");
  if (!dish.isAvailable) {
    throw new AppError("DISH_UNAVAILABLE", "This dish is currently unavailable.");
  }
  const orderability = checkRestaurantOrderable(dish.restaurant, profile);
  if (!orderability.isOpen) {
    throw new AppError("RESTAURANT_CLOSED", "This kitchen is closed right now.");
  }
  if (!orderability.orderable) {
    throw new AppError("OUT_OF_DELIVERY_RANGE", "This restaurant is outside your delivery range.");
  }
  const safety = validateDishForUser(profile, dish);
  if (!safety.allowed && safety.code) {
    throw new AppError(safety.code, safety.message ?? "This dish does not fit your restrictions.", {
      dishId: dish.id,
      name: dish.name,
      reason: safety.reason,
      conflicts: safety.conflicts,
      diet: safety.diet,
    });
  }

  const unitPricePaise = dish.pricePaise;
  const lineTotalPaise = unitPricePaise * input.quantity;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.cart.findFirst({
      where: { userId, status: "ACTIVE" },
      include: { items: true },
    });

    if (existing && existing.restaurantId !== dish.restaurantId && existing.items.length > 0) {
      if (!input.replaceExistingRestaurant) {
        throw new AppError(
          "CART_RESTAURANT_MISMATCH",
          `Your cart already has items from another restaurant. Confirm if you want to replace them with ${dish.restaurant.name}.`,
          {
            currentRestaurantId: existing.restaurantId,
            requestedRestaurantId: dish.restaurantId,
            requestedRestaurantName: dish.restaurant.name,
          },
        );
      }
      await invalidateConfirmations(tx, existing.id);
      await tx.cart.update({ where: { id: existing.id }, data: { status: "ABANDONED" } });
      const totals = totalsFor([{ lineTotalPaise }], dish.restaurant.baseDeliveryFeePaise);
      await tx.cart.create({
        data: {
          userId,
          restaurantId: dish.restaurantId,
          status: "ACTIVE",
          version: 1,
          ...totals,
          items: {
            create: [
              {
                dishId: dish.id,
                quantity: input.quantity,
                unitPricePaise,
                lineTotalPaise,
              },
            ],
          },
        },
      });
      return;
    }

    if (!existing) {
      const totals = totalsFor([{ lineTotalPaise }], dish.restaurant.baseDeliveryFeePaise);
      await tx.cart.create({
        data: {
          userId,
          restaurantId: dish.restaurantId,
          status: "ACTIVE",
          version: 1,
          ...totals,
          items: {
            create: [
              {
                dishId: dish.id,
                quantity: input.quantity,
                unitPricePaise,
                lineTotalPaise,
              },
            ],
          },
        },
      });
      return;
    }

    const cartId = existing.id;
    if (existing.restaurantId !== dish.restaurantId) {
      // Only possible when the active cart is empty; switching is allowed then.
      await tx.cart.update({
        where: { id: cartId },
        data: { restaurantId: dish.restaurantId },
      });
    }

    const existingItem = existing.items.find((i) => i.dishId === dish.id);
    if (existingItem) {
      const newQuantity = existingItem.quantity + input.quantity;
      if (newQuantity > 20) {
        throw new AppError("INVALID_INPUT", "Quantity for a dish cannot exceed 20.", {
          maxQuantity: 20,
          currentQuantity: existingItem.quantity,
        });
      }
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: {
          quantity: newQuantity,
          unitPricePaise,
          lineTotalPaise: unitPricePaise * newQuantity,
        },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId,
          dishId: dish.id,
          quantity: input.quantity,
          unitPricePaise,
          lineTotalPaise,
        },
      });
    }

    const items = await tx.cartItem.findMany({ where: { cartId } });
    const totals = totalsFor(items, dish.restaurant.baseDeliveryFeePaise);
    await tx.cart.update({
      where: { id: cartId },
      data: { ...totals, version: { increment: 1 } },
    });
    await invalidateConfirmations(tx, cartId);
  });

  return getCartView(userId);
}

export async function updateCartItem(params: {
  userId: string;
  itemId: string;
  quantity: number;
}): Promise<CartOutput> {
  const { userId, itemId, quantity } = params;
  if (!isUuid(itemId)) throw new AppError("NOT_FOUND", "Cart item not found.");
  const item = await prisma.cartItem.findFirst({
    where: { id: itemId, cart: { userId, status: "ACTIVE" } },
    include: { cart: { include: { restaurant: true } } },
  });
  if (!item) throw new AppError("NOT_FOUND", "Cart item not found.");
  if (quantity < 1 || quantity > 20) {
    throw new AppError("INVALID_INPUT", "Quantity must be between 1 and 20.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.cartItem.update({
      where: { id: itemId },
      data: { quantity, lineTotalPaise: item.unitPricePaise * quantity },
    });
    const items = await tx.cartItem.findMany({ where: { cartId: item.cartId } });
    const totals = totalsFor(items, item.cart.restaurant.baseDeliveryFeePaise);
    await tx.cart.update({
      where: { id: item.cartId },
      data: { ...totals, version: { increment: 1 } },
    });
    await invalidateConfirmations(tx, item.cartId);
  });

  return getCartView(userId);
}

export async function removeCartItem(params: { userId: string; itemId: string }): Promise<CartOutput> {
  const { userId, itemId } = params;
  if (!isUuid(itemId)) throw new AppError("NOT_FOUND", "Cart item not found.");
  const item = await prisma.cartItem.findFirst({
    where: { id: itemId, cart: { userId, status: "ACTIVE" } },
    include: { cart: { include: { restaurant: true } } },
  });
  if (!item) throw new AppError("NOT_FOUND", "Cart item not found.");

  await prisma.$transaction(async (tx) => {
    await tx.cartItem.delete({ where: { id: itemId } });
    const items = await tx.cartItem.findMany({ where: { cartId: item.cartId } });
    const totals = totalsFor(items, item.cart.restaurant.baseDeliveryFeePaise);
    await tx.cart.update({
      where: { id: item.cartId },
      data: { ...totals, version: { increment: 1 } },
    });
    await invalidateConfirmations(tx, item.cartId);
  });

  return getCartView(userId);
}

export async function clearCart(userId: string): Promise<CartOutput> {
  const profile = await getProfileRecord(userId);
  const cart = await prisma.cart.findFirst({ where: { userId, status: "ACTIVE" } });
  if (!cart) return emptyCartView(profile.defaultBudgetPaise);
  await prisma.$transaction(async (tx) => {
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        subtotalPaise: 0,
        deliveryFeePaise: 0,
        taxPaise: 0,
        totalPaise: 0,
        version: { increment: 1 },
      },
    });
    await invalidateConfirmations(tx, cart.id);
  });
  const refreshed = await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } });
  return emptyCartView(profile.defaultBudgetPaise, refreshed.id, refreshed.version);
}

export { mergeDiets, isRestaurantOpenNow };
