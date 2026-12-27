import { randomBytes } from "node:crypto";
import {
  isCancellable,
  ORDER_STATUS_LABELS,
  paiseToRupees,
  publicDishDiet,
  rupeesToPaise,
} from "@twiggy/domain";
import { prisma, type Prisma } from "@twiggy/database";
import type {
  OrderOutput,
  PlaceOrderInput,
  PreviewOrderInput,
  PreviewOutput,
} from "@twiggy/contracts";
import { getCommerceConfig } from "../config";
import { AppError } from "../errors";
import { publishOrderEvent } from "../events";
import {
  computeCartFingerprint,
  computeProfileFingerprint,
  sha256Hex,
} from "../fingerprints";
import { validateCartForUser, validateDishForUser } from "../guardrails";
import { isUuid } from "../utils";
import { cartInclude } from "./cart.service";
import {
  checkRestaurantOrderable,
  computeDishEta,
  type RestaurantOrderability,
} from "./delivery.service";
import { getProfileRecord } from "./profile.service";

export const orderInclude = {
  restaurant: true,
  items: { orderBy: { createdAt: "asc" as const } },
  events: { orderBy: { createdAt: "asc" as const } },
} as const;

type OrderRecord = Awaited<
  ReturnType<typeof prisma.order.findFirst<{ include: typeof orderInclude }>>
>;
type OrderWithRelations = NonNullable<OrderRecord>;

export function serializeOrder(order: OrderWithRelations): OrderOutput {
  return {
    orderId: order.id,
    publicOrderNumber: order.publicOrderNumber,
    restaurant: {
      restaurantId: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
    },
    status: order.status,
    items: order.items.map((i) => ({
      dishId: i.dishId,
      dishName: i.dishNameSnapshot,
      quantity: i.quantity,
      unitPrice: paiseToRupees(i.unitPricePaise),
      lineTotal: paiseToRupees(i.lineTotalPaise),
      diet: i.dietSnapshot,
      allergens: i.allergensSnapshot,
    })),
    deliveryAddress: order.deliveryAddressSnapshot as Record<string, unknown>,
    subtotal: paiseToRupees(order.subtotalPaise),
    deliveryFee: paiseToRupees(order.deliveryFeePaise),
    taxes: paiseToRupees(order.taxPaise),
    total: paiseToRupees(order.totalPaise),
    currency: "INR",
    estimatedDeliveryMinutes: order.estimatedDeliveryMinutes,
    placedAt: order.placedAt.toISOString(),
    acceptedAt: order.acceptedAt ? order.acceptedAt.toISOString() : null,
    deliveredAt: order.deliveredAt ? order.deliveredAt.toISOString() : null,
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    cancellationReason: order.cancellationReason,
    isSimulated: order.isSimulated,
    cancellingAllowed: isCancellable(order.status),
    timeline: order.events.map((e) => ({
      id: e.id,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      message: e.message,
      createdAt: e.createdAt.toISOString(),
    })),
    message:
      order.status === "CANCELLED"
        ? `Order ${order.publicOrderNumber} was cancelled. This is a simulated demo order.`
        : `${ORDER_STATUS_LABELS[order.status]} · Order ${order.publicOrderNumber} (simulated demo order).`,
  };
}

export type PreviewInput = PreviewOrderInput & {
  cartId?: string;
  perOrderBudget?: number | null;
};

/**
 * Validates the cart against the latest profile, prices, availability and
 * budget, then issues a short-lived, user/cart/profile-bound confirmation ID.
 * This never places an order.
 */
export async function previewOrder(userId: string, input: PreviewInput = {}): Promise<PreviewOutput> {
  const cfg = getCommerceConfig();

  return prisma.$transaction(
    async (tx) => {
      const profile = await getProfileRecord(userId, tx);
      const active = await tx.cart.findFirst({
        where: { userId, status: "ACTIVE" },
        include: cartInclude,
      });

      if (input.cartId !== undefined) {
        const requested = isUuid(input.cartId)
          ? await tx.cart.findFirst({ where: { id: input.cartId, userId }, include: cartInclude })
          : null;
        if (!requested) throw new AppError("NOT_FOUND", "Cart not found.");
        if (requested.status !== "ACTIVE" || !active || active.id !== requested.id) {
          throw new AppError("CART_CHANGED", "Your cart changed. Please review it again.", {
            code: "CART_CHANGED",
          });
        }
      }

      if (!active || active.items.length === 0) {
        throw new AppError("CART_EMPTY", "Your cart is empty. Add a dish before previewing your order.");
      }

      const orderability = checkRestaurantOrderable(active.restaurant, profile);
      if (!orderability.isOpen) {
        throw new AppError("RESTAURANT_CLOSED", "This kitchen is closed right now.");
      }
      if (!orderability.orderable) {
        throw new AppError("OUT_OF_DELIVERY_RANGE", "This restaurant is outside your delivery range.");
      }

      for (const item of active.items) {
        if (!item.dish.isAvailable) {
          throw new AppError("DISH_UNAVAILABLE", `${item.dish.name} is currently unavailable.`, {
            dishId: item.dishId,
          });
        }
        const safety = validateDishForUser(profile, item.dish);
        if (!safety.allowed && safety.code) {
          throw new AppError(safety.code, safety.message ?? "An item in your cart conflicts with your restrictions.", {
            dishId: item.dishId,
            name: item.dish.name,
            conflicts: safety.conflicts,
          });
        }
      }

      const priced = active.items.map((item) => ({
        item,
        dish: item.dish,
        quantity: item.quantity,
        currentUnitPaise: item.dish.pricePaise,
        currentLinePaise: item.dish.pricePaise * item.quantity,
      }));

      const subtotalPaise = priced.reduce((sum, p) => sum + p.currentLinePaise, 0);
      const deliveryFeePaise = active.restaurant.baseDeliveryFeePaise;
      const taxPaise = 0;
      const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise;

      let cartVersion = active.version;
      const priceChanged = priced.some((p) => p.item.unitPricePaise !== p.currentUnitPaise);
      const totalsChanged =
        active.subtotalPaise !== subtotalPaise ||
        active.deliveryFeePaise !== deliveryFeePaise ||
        active.taxPaise !== taxPaise ||
        active.totalPaise !== totalPaise;

      if (priceChanged || totalsChanged) {
        for (const p of priced) {
          if (p.item.unitPricePaise !== p.currentUnitPaise) {
            await tx.cartItem.update({
              where: { id: p.item.id },
              data: {
                unitPricePaise: p.currentUnitPaise,
                lineTotalPaise: p.currentLinePaise,
              },
            });
          }
        }
        cartVersion = active.version + 1;
        await tx.cart.update({
          where: { id: active.id },
          data: {
            subtotalPaise,
            deliveryFeePaise,
            taxPaise,
            totalPaise,
            version: cartVersion,
          },
        });
        await tx.orderConfirmation.updateMany({
          where: { cartId: active.id, status: "PENDING" },
          data: { status: "INVALIDATED" },
        });
      }

      // Budget: an explicit per-order budget replaces the profile budget for
      // this order only. acknowledgeBudgetOverride=true explicitly lifts the
      // profile budget cap for this order. The profile itself is never changed.
      let budgetLimitPaise: number | null;
      if (input.perOrderBudget !== undefined && input.perOrderBudget !== null) {
        budgetLimitPaise = rupeesToPaise(input.perOrderBudget);
      } else if (input.acknowledgeBudgetOverride === true) {
        budgetLimitPaise = null;
      } else {
        budgetLimitPaise = profile.defaultBudgetPaise;
      }

      if (budgetLimitPaise !== null && totalPaise > budgetLimitPaise) {
        throw new AppError(
          "BUDGET_EXCEEDED",
          `Your total is ₹${paiseToRupees(totalPaise)}, above your budget of ₹${paiseToRupees(budgetLimitPaise)}. Increase your budget, remove an item, or pick a cheaper option.`,
          {
            total: paiseToRupees(totalPaise),
            budget: paiseToRupees(budgetLimitPaise),
            overBy: paiseToRupees(totalPaise - budgetLimitPaise),
          },
        );
      }

      const etas = priced.map((p) => computeDishEta(active.restaurant, p.dish.prepTimeMinutes, profile));
      const maxTravel = etas.reduce(
        (best, cur) => (cur.etaMinutes > best.etaMinutes ? cur : best),
        etas[0]!,
      );
      const prepMax = Math.max(...priced.map((p) => p.dish.prepTimeMinutes));
      const etaBreakdown = {
        prepMinutes: prepMax,
        distanceKm: maxTravel.distanceKm,
        travelMinutes: maxTravel.travelMinutes,
        dispatchBufferMinutes: maxTravel.dispatchBufferMinutes,
        etaMinutes: prepMax + maxTravel.travelMinutes + maxTravel.dispatchBufferMinutes,
        isEstimate: maxTravel.isEstimate,
      };

      const requiresHighValueAcknowledgement = totalPaise > cfg.highValueThresholdPaise;
      const cartFingerprint = computeCartFingerprint({
        restaurantId: active.restaurantId,
        items: priced.map((p) => ({
          dishId: p.dish.id,
          quantity: p.quantity,
          unitPricePaise: p.currentUnitPaise,
        })),
        subtotalPaise,
        deliveryFeePaise,
        taxPaise,
        totalPaise,
      });
      const profileFingerprint = computeProfileFingerprint(profile);

      await tx.orderConfirmation.updateMany({
        where: { cartId: active.id, status: "PENDING" },
        data: { status: "INVALIDATED" },
      });

      const rawToken = randomBytes(32).toString("base64url");
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + cfg.confirmationTtlSeconds * 1000);

      await tx.orderConfirmation.create({
        data: {
          confirmationId: tokenHash,
          userId,
          cartId: active.id,
          cartVersion,
          profileFingerprint,
          cartFingerprint,
          totalPaise,
          budgetLimitPaise,
          status: "PENDING",
          expiresAt,
        },
      });

      const items = priced.map((p) => ({
        dishId: p.dish.id,
        name: p.dish.name,
        quantity: p.quantity,
        unitPrice: paiseToRupees(p.currentUnitPaise),
        lineTotal: paiseToRupees(p.currentLinePaise),
        diet: publicDishDiet(p.dish.dietType as "veg" | "egg" | "nonveg"),
        allergens: p.dish.allergens,
      }));

      const summary = items.map((i) => `${i.quantity} × ${i.name}`).join(", ");
      const highValueText = requiresHighValueAcknowledgement
        ? ` This total is above ₹${paiseToRupees(cfg.highValueThresholdPaise)}, so it needs an extra high-value acknowledgement before placement.`
        : "";

      return {
        confirmationId: rawToken,
        expiresAt: expiresAt.toISOString(),
        cartId: active.id,
        cartVersion,
        restaurant: {
          restaurantId: active.restaurant.id,
          name: active.restaurant.name,
          city: active.restaurant.city,
        },
        deliveryAddress: { city: profile.city, address: profile.addressLine },
        items,
        subtotal: paiseToRupees(subtotalPaise),
        deliveryFee: paiseToRupees(deliveryFeePaise),
        taxes: paiseToRupees(taxPaise),
        total: paiseToRupees(totalPaise),
        budget: budgetLimitPaise === null ? null : paiseToRupees(budgetLimitPaise),
        etaMinutes: etaBreakdown.etaMinutes,
        etaBreakdown,
        safety: {
          dietValid: true,
          allergensValid: true,
          restaurantOpen: true,
          budgetValid: true,
        },
        requiresHighValueAcknowledgement,
        highValueThreshold: paiseToRupees(cfg.highValueThresholdPaise),
        committed: false,
        message: `Order preview for ${active.restaurant.name}: ${summary}. Total ₹${paiseToRupees(totalPaise)}.${highValueText} Nothing has been ordered yet. Reply with explicit confirmation to place this order (preview expires at ${expiresAt.toISOString()}).`,
      };
    },
    { timeout: 30_000 },
  );
}

/**
 * Transactional order placement. Requires a valid, unexpired, unconsumed
 * confirmation ID bound to this user, this exact cart state and this exact
 * profile state. Consumes the confirmation exactly once.
 */
export async function placeOrder(userId: string, input: PlaceOrderInput): Promise<OrderOutput> {
  if (!input.confirmationId || input.confirmationId.trim().length === 0) {
    throw new AppError("CONFIRMATION_REQUIRED", "A confirmation ID from preview_order is required before placing an order.");
  }
  const cfg = getCommerceConfig();
  const tokenHash = sha256Hex(input.confirmationId.trim());

  const order = await prisma.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM order_confirmations WHERE confirmation_id = ${tokenHash} FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new AppError("CONFIRMATION_INVALID", "This confirmation is not valid. Please preview your order again.");
      }
      const confirmation = await tx.orderConfirmation.findUnique({
        where: { confirmationId: tokenHash },
      });
      if (!confirmation) {
        throw new AppError("CONFIRMATION_INVALID", "This confirmation is not valid. Please preview your order again.");
      }
      if (confirmation.userId !== userId) {
        // Do not disclose that another user's confirmation exists.
        throw new AppError("CONFIRMATION_INVALID", "This confirmation is not valid. Please preview your order again.");
      }

      const now = new Date();
      if (confirmation.status === "CONSUMED") {
        throw new AppError("CONFIRMATION_ALREADY_USED", "This confirmation was already used. Please preview your order again.");
      }
      if (confirmation.status === "EXPIRED") {
        throw new AppError("CONFIRMATION_EXPIRED", "This preview expired. Please preview your order again.");
      }
      if (confirmation.status === "INVALIDATED") {
        // Report the specific reason the preview stopped being valid.
        const profileNow = await getProfileRecord(userId, tx);
        if (computeProfileFingerprint(profileNow) !== confirmation.profileFingerprint) {
          throw new AppError("PROFILE_CHANGED", "Your profile changed after preview. Please preview your order again.");
        }
        const cartNow = await tx.cart.findFirst({ where: { id: confirmation.cartId, userId } });
        if (
          !cartNow ||
          cartNow.status !== "ACTIVE" ||
          cartNow.version !== confirmation.cartVersion
        ) {
          throw new AppError("CART_CHANGED", "Your cart changed after preview. Please preview your order again.");
        }
        throw new AppError("CONFIRMATION_INVALID", "This preview is no longer valid because something changed. Please preview your order again.");
      }
      if (confirmation.expiresAt.getTime() <= now.getTime()) {
        await tx.orderConfirmation.update({
          where: { id: confirmation.id },
          data: { status: "EXPIRED" },
        });
        throw new AppError("CONFIRMATION_EXPIRED", "This preview expired. Please preview your order again.");
      }

      const cart = await tx.cart.findFirst({
        where: { id: confirmation.cartId, userId },
        include: cartInclude,
      });
      if (!cart || cart.status !== "ACTIVE") {
        throw new AppError("CART_CHANGED", "Your cart changed after preview. Please preview your order again.");
      }
      if (cart.version !== confirmation.cartVersion) {
        throw new AppError("CART_CHANGED", "Your cart changed after preview. Please preview your order again.");
      }

      const storedFingerprint = computeCartFingerprint({
        restaurantId: cart.restaurantId,
        items: cart.items.map((i) => ({
          dishId: i.dishId,
          quantity: i.quantity,
          unitPricePaise: i.unitPricePaise,
        })),
        subtotalPaise: cart.subtotalPaise,
        deliveryFeePaise: cart.deliveryFeePaise,
        taxPaise: cart.taxPaise,
        totalPaise: cart.totalPaise,
      });
      if (storedFingerprint !== confirmation.cartFingerprint) {
        throw new AppError("CART_CHANGED", "Your cart changed after preview. Please preview your order again.");
      }

      const profile = await getProfileRecord(userId, tx);
      const profileFingerprint = computeProfileFingerprint(profile);
      if (profileFingerprint !== confirmation.profileFingerprint) {
        throw new AppError("PROFILE_CHANGED", "Your profile changed after preview. Please preview your order again.");
      }

      const orderability: RestaurantOrderability = checkRestaurantOrderable(cart.restaurant, profile, now);
      if (!orderability.isOpen) {
        throw new AppError("RESTAURANT_CLOSED", "This kitchen is closed right now.");
      }
      if (!orderability.orderable) {
        throw new AppError("OUT_OF_DELIVERY_RANGE", "This restaurant is outside your delivery range.");
      }

      if (cart.items.length === 0) {
        throw new AppError("CART_EMPTY", "Your cart is empty.");
      }

      for (const item of cart.items) {
        if (!item.dish.isAvailable) {
          throw new AppError("DISH_UNAVAILABLE", `${item.dish.name} is currently unavailable.`, {
            dishId: item.dishId,
          });
        }
      }
      const cartCheck = validateCartForUser(
        profile,
        cart.items.map((i) => ({ dish: i.dish, name: i.dish.name })),
      );
      if (!cartCheck.allowed) {
        const v = cartCheck.violations[0]!;
        throw new AppError(v.code, v.message, { dishId: v.dishId, name: v.name, conflicts: v.conflicts });
      }

      const current = cart.items.map((item) => ({
        item,
        currentUnitPaise: item.dish.pricePaise,
        currentLinePaise: item.dish.pricePaise * item.quantity,
      }));
      const subtotalPaise = current.reduce((sum, c) => sum + c.currentLinePaise, 0);
      const deliveryFeePaise = cart.restaurant.baseDeliveryFeePaise;
      const taxPaise = 0;
      const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise;

      const currentFingerprint = computeCartFingerprint({
        restaurantId: cart.restaurantId,
        items: current.map((c) => ({
          dishId: c.item.dishId,
          quantity: c.item.quantity,
          unitPricePaise: c.currentUnitPaise,
        })),
        subtotalPaise,
        deliveryFeePaise,
        taxPaise,
        totalPaise,
      });
      if (currentFingerprint !== confirmation.cartFingerprint || totalPaise !== confirmation.totalPaise) {
        throw new AppError("CART_CHANGED", "A price or item changed after preview. Please preview your order again.");
      }

      if (confirmation.budgetLimitPaise !== null && totalPaise > confirmation.budgetLimitPaise) {
        throw new AppError("BUDGET_EXCEEDED", "Your order total exceeds the approved budget.", {
          total: paiseToRupees(totalPaise),
          budget: paiseToRupees(confirmation.budgetLimitPaise),
        });
      }

      if (totalPaise > cfg.highValueThresholdPaise && input.highValueAcknowledged !== true) {
        throw new AppError(
          "HIGH_VALUE_ACK_REQUIRED",
          `This order total is ₹${paiseToRupees(totalPaise)}, above ₹${paiseToRupees(cfg.highValueThresholdPaise)}. Set highValueAcknowledged=true to confirm this high-value order.`,
          {
            total: paiseToRupees(totalPaise),
            threshold: paiseToRupees(cfg.highValueThresholdPaise),
            requiresHighValueAcknowledgement: true,
          },
        );
      }

      const etas = current.map((c) => computeDishEta(cart.restaurant, c.item.dish.prepTimeMinutes, profile));
      const etaMinutes = Math.max(...etas.map((e) => e.etaMinutes));

      const datePart = now.toISOString().slice(2, 10).replace(/-/g, "");
      const publicOrderNumber = `TG-${datePart}-${randomBytes(4).toString("hex").toUpperCase()}`;
      const nextTransitionAt = cfg.simulatorEnabled
        ? new Date(now.getTime() + cfg.simulatorStepSeconds * 1000)
        : null;

      const created = await tx.order.create({
        data: {
          publicOrderNumber,
          userId,
          restaurantId: cart.restaurantId,
          deliveryAddressSnapshot: {
            city: profile.city,
            address: profile.addressLine,
            landmark: profile.landmark ?? null,
            postalCode: profile.postalCode ?? null,
            latitude: profile.latitude,
            longitude: profile.longitude,
            recipientName: profile.name,
            simulated: true,
          },
          status: "PLACED",
          subtotalPaise,
          deliveryFeePaise,
          taxPaise,
          totalPaise,
          estimatedDeliveryMinutes: etaMinutes,
          placedAt: now,
          isSimulated: true,
          nextTransitionAt,
          items: {
            create: current.map((c) => ({
              dishId: c.item.dish.id,
              dishNameSnapshot: c.item.dish.name,
              quantity: c.item.quantity,
              unitPricePaise: c.currentUnitPaise,
              lineTotalPaise: c.currentLinePaise,
              dietSnapshot: c.item.dish.dietType,
              allergensSnapshot: c.item.dish.allergens,
            })),
          },
          events: {
            create: {
              fromStatus: null,
              toStatus: "PLACED",
              message: "Order placed (simulated demo order).",
            },
          },
        },
        include: orderInclude,
      });

      const consumed = await tx.orderConfirmation.updateMany({
        where: { id: confirmation.id, status: "PENDING" },
        data: { status: "CONSUMED", consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new AppError("CONFIRMATION_ALREADY_USED", "This confirmation was already used. Please preview your order again.");
      }

      await tx.cart.update({
        where: { id: cart.id },
        data: { status: "CHECKED_OUT" },
      });

      return created;
    },
    { timeout: 30_000 },
  );

  publishOrderEvent({ orderId: order.id, type: "created" });
  return serializeOrder(order);
}

export async function listOrders(
  userId: string,
  opts: { status?: string; limit?: number } = {},
): Promise<OrderOutput[]> {
  const limit = Math.max(1, Math.min(50, opts.limit ?? 20));
  const validStatuses = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];
  const status = opts.status && validStatuses.includes(opts.status) ? opts.status : undefined;
  const orders = await prisma.order.findMany({
    where: { userId, ...(status ? { status: status as OrderOutput["status"] } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: orderInclude,
  });
  return orders.map(serializeOrder);
}

export async function getOrder(userId: string, orderIdOrNumber: string): Promise<OrderOutput> {
  const value = orderIdOrNumber.trim();
  const order = await prisma.order.findFirst({
    where: {
      userId,
      OR: isUuid(value)
        ? [{ id: value }, { publicOrderNumber: value.toUpperCase() }]
        : [{ publicOrderNumber: value.toUpperCase() }],
    },
    include: orderInclude,
  });
  if (!order) throw new AppError("NOT_FOUND", "Order not found.");
  return serializeOrder(order);
}

export async function trackOrder(
  userId: string,
  input: { orderId?: string; publicOrderNumber?: string },
): Promise<OrderOutput> {
  const or: Prisma.OrderWhereInput[] = [];
  if (input.orderId) {
    if (isUuid(input.orderId)) or.push({ id: input.orderId });
  }
  if (input.publicOrderNumber) {
    or.push({ publicOrderNumber: input.publicOrderNumber.trim().toUpperCase() });
  }
  if (or.length === 0) {
    throw new AppError("NOT_FOUND", "Order not found.");
  }
  const order = await prisma.order.findFirst({
    where: { userId, OR: or },
    include: orderInclude,
  });
  if (!order) throw new AppError("NOT_FOUND", "Order not found.");
  return serializeOrder(order);
}

export async function cancelOrder(userId: string, input: { orderId: string; reason?: string }): Promise<OrderOutput> {
  const orderId = input.orderId.trim();
  if (!isUuid(orderId)) throw new AppError("NOT_FOUND", "Order not found.");

  const cancelled = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM orders WHERE id = ${orderId}::uuid AND user_id = ${userId}::uuid FOR UPDATE
    `;
    if (locked.length === 0) throw new AppError("NOT_FOUND", "Order not found.");
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order || order.userId !== userId) throw new AppError("NOT_FOUND", "Order not found.");
    if (!isCancellable(order.status)) {
      throw new AppError("ORDER_NOT_CANCELLABLE", `This order cannot be cancelled because it is already ${order.status}.`, {
        status: order.status,
      });
    }
    const now = new Date();
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancellationReason: input.reason?.trim() || "Cancelled by user",
        nextTransitionAt: null,
      },
    });
    await tx.orderStatusEvent.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: "CANCELLED",
        message: "Order cancelled (simulated demo order).",
      },
    });
    const updated = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: orderInclude,
    });
    return updated;
  });

  publishOrderEvent({ orderId: cancelled.id, type: "status" });
  return serializeOrder(cancelled);
}
