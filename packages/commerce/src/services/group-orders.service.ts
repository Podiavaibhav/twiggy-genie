import { randomBytes } from "node:crypto";
import { paiseToRupees } from "@twiggy/domain";
import { prisma, type Prisma } from "@twiggy/database";
import type { GroupOrderOutput, GroupOrderView, PreviewOutput } from "@twiggy/contracts";
import { AppError } from "../errors";
import { validateDishForUser } from "../guardrails";
import { checkRestaurantOrderable } from "./delivery.service";
import { previewOrder, placeOrder } from "./orders.service";
import { getProfileRecord } from "./profile.service";
import { getMenu } from "./restaurants.service";

const GROUP_TTL_HOURS = 24;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const groupInclude = {
  restaurant: true,
  members: {
    orderBy: { createdAt: "asc" as const },
    include: {
      items: { orderBy: { createdAt: "asc" as const }, include: { dish: true } },
    },
  },
  items: {
    orderBy: { createdAt: "asc" as const },
    include: { dish: true, member: true },
  },
  order: true,
} satisfies Prisma.GroupOrderInclude;

type GroupRecord = Prisma.GroupOrderGetPayload<{ include: typeof groupInclude }>;

function shareUrlFor(code: string): string {
  const base = (process.env.WEB_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/group/${code}`;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function serializeGroupOrder(group: GroupRecord): GroupOrderOutput {
  const items = group.items.map((item) => ({
    itemId: item.id,
    memberId: item.memberId,
    memberName: item.member.name,
    dishId: item.dishId,
    dishName: item.dish.name,
    quantity: item.quantity,
    unitPrice: paiseToRupees(item.dish.pricePaise),
    lineTotal: paiseToRupees(item.dish.pricePaise * item.quantity),
    isAvailable: item.dish.isAvailable,
  }));
  const subtotalPaise = group.items.reduce((sum, i) => sum + i.dish.pricePaise * i.quantity, 0);
  const deliveryFeePaise = group.items.length > 0 ? group.restaurant.baseDeliveryFeePaise : 0;
  const members = group.members
    .map((member) => {
      const memberItems = group.items.filter((i) => i.memberId === member.id);
      return {
        memberId: member.id,
        name: member.name,
        itemCount: memberItems.reduce((sum, i) => sum + i.quantity, 0),
        subtotal: paiseToRupees(memberItems.reduce((sum, i) => sum + i.dish.pricePaise * i.quantity, 0)),
      };
    })
    .filter((m) => m.itemCount > 0);

  return {
    code: group.code,
    shareUrl: shareUrlFor(group.code),
    status: group.status,
    restaurant: {
      restaurantId: group.restaurant.id,
      name: group.restaurant.name,
      city: group.restaurant.city,
    },
    expiresAt: group.expiresAt.toISOString(),
    members,
    items,
    memberCount: members.length,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal: paiseToRupees(subtotalPaise),
    deliveryFee: paiseToRupees(deliveryFeePaise),
    total: paiseToRupees(subtotalPaise + deliveryFeePaise),
    order: group.order
      ? {
          orderId: group.order.id,
          publicOrderNumber: group.order.publicOrderNumber,
          status: group.order.status,
          total: paiseToRupees(group.order.totalPaise),
        }
      : null,
  };
}

async function generateUniqueCode(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const bytes = randomBytes(8);
    let code = "";
    for (let i = 0; i < 8; i += 1) {
      code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
    }
    const existing = await prisma.groupOrder.findUnique({ where: { code }, select: { id: true } });
    if (!existing) return code;
  }
  throw new AppError("INTERNAL_ERROR", "Could not create a group code. Please try again.");
}

async function loadGroupRecord(codeInput: string): Promise<GroupRecord> {
  const code = normalizeCode(codeInput);
  let group: GroupRecord | null = await prisma.groupOrder.findUnique({ where: { code }, include: groupInclude });
  if (!group) throw new AppError("NOT_FOUND", "Group order not found. Check the link and try again.");

  if (group.status === "OPEN" && group.expiresAt.getTime() <= Date.now()) {
    await prisma.groupOrder.update({ where: { id: group.id }, data: { status: "CANCELLED" } });
    group = await prisma.groupOrder.findUniqueOrThrow({ where: { id: group.id }, include: groupInclude });
  }
  return group;
}

/** Host creates a group order for one open restaurant. */
export async function createGroupOrder(params: {
  userId: string;
  restaurantId: string;
}): Promise<GroupOrderOutput> {
  const profile = await getProfileRecord(params.userId);
  const restaurant = await prisma.restaurant.findUnique({ where: { id: params.restaurantId } });
  if (!restaurant) throw new AppError("NOT_FOUND", "Restaurant not found.");

  const orderability = checkRestaurantOrderable(restaurant, profile);
  if (!orderability.isOpen) throw new AppError("RESTAURANT_CLOSED", "This kitchen is closed right now.");
  if (!orderability.orderable) {
    throw new AppError("OUT_OF_DELIVERY_RANGE", "This restaurant is outside your delivery range.");
  }

  const code = await generateUniqueCode();
  const expiresAt = new Date(Date.now() + GROUP_TTL_HOURS * 60 * 60 * 1000);
  const group = await prisma.groupOrder.create({
    data: {
      code,
      hostUserId: params.userId,
      restaurantId: restaurant.id,
      expiresAt,
      members: { create: [{ name: profile.name, userId: params.userId }] },
    },
    include: groupInclude,
  });
  return serializeGroupOrder(group);
}

/** Public view used by the shared link page and by Genie. */
export async function getGroupOrderView(params: {
  code: string;
  viewerUserId?: string;
}): Promise<GroupOrderView> {
  const group = await loadGroupRecord(params.code);
  const menu = await getMenu({
    userId: group.hostUserId,
    input: { restaurantId: group.restaurantId },
  });
  return {
    group: {
      ...serializeGroupOrder(group),
      isHost: params.viewerUserId === group.hostUserId,
    },
    menu,
  };
}

export async function getGroupOrderByCode(params: {
  code: string;
  viewerUserId?: string;
}): Promise<GroupOrderOutput> {
  const group = await loadGroupRecord(params.code);
  return {
    ...serializeGroupOrder(group),
    isHost: params.viewerUserId === group.hostUserId,
  };
}

/** A friend adds a dish from the shared link. Name identifies the member. */
export async function addGroupOrderItem(params: {
  code: string;
  memberName: string;
  dishId: string;
  quantity: number;
}): Promise<GroupOrderView> {
  const memberName = params.memberName.trim();
  if (memberName.length < 1 || memberName.length > 40) {
    throw new AppError("INVALID_INPUT", "Enter your name (up to 40 characters).");
  }
  if (!Number.isInteger(params.quantity) || params.quantity < 1 || params.quantity > 20) {
    throw new AppError("INVALID_INPUT", "Quantity must be between 1 and 20.");
  }
  const group = await loadGroupRecord(params.code);
  if (group.status !== "OPEN") {
    throw new AppError("INVALID_INPUT", "This group order is no longer open.");
  }

  const dish = await prisma.dish.findUnique({
    where: { id: params.dishId },
    include: { restaurant: true },
  });
  if (!dish || dish.restaurantId !== group.restaurantId) {
    throw new AppError("INVALID_INPUT", "This dish is not on this restaurant's menu.");
  }
  if (!dish.isAvailable) {
    throw new AppError("DISH_UNAVAILABLE", `${dish.name} is currently unavailable.`);
  }

  // The combined order is placed on the host's profile, so every item must be
  // safe for the host. Backend guardrails stay authoritative.
  const hostProfile = await getProfileRecord(group.hostUserId);
  const safety = validateDishForUser(hostProfile, dish);
  if (!safety.allowed && safety.code) {
    throw new AppError(safety.code, safety.message ?? "This dish does not fit the host's restrictions.", {
      dishId: dish.id,
      name: dish.name,
      conflicts: safety.conflicts,
    });
  }

  await prisma.$transaction(async (tx) => {
    const member = await tx.groupOrderMember.upsert({
      where: { groupOrderId_name: { groupOrderId: group.id, name: memberName } },
      update: {},
      create: { groupOrderId: group.id, name: memberName },
    });
    const existing = await tx.groupOrderItem.findUnique({
      where: { memberId_dishId: { memberId: member.id, dishId: dish.id } },
    });
    if (existing) {
      const next = existing.quantity + params.quantity;
      if (next > 20) {
        throw new AppError("INVALID_INPUT", `Quantity for ${dish.name} cannot exceed 20.`);
      }
      await tx.groupOrderItem.update({ where: { id: existing.id }, data: { quantity: next } });
    } else {
      await tx.groupOrderItem.create({
        data: { groupOrderId: group.id, memberId: member.id, dishId: dish.id, quantity: params.quantity },
      });
    }
  });

  return getGroupOrderView({ code: group.code });
}

export async function updateGroupOrderItem(params: {
  code: string;
  itemId: string;
  memberName: string;
  quantity: number;
}): Promise<GroupOrderView> {
  const group = await loadGroupRecord(params.code);
  if (group.status !== "OPEN") {
    throw new AppError("INVALID_INPUT", "This group order is no longer open.");
  }
  const item = await prisma.groupOrderItem.findUnique({
    where: { id: params.itemId },
    include: { member: true },
  });
  if (!item || item.groupOrderId !== group.id) throw new AppError("NOT_FOUND", "Group item not found.");
  if (item.member.name.toLowerCase() !== params.memberName.trim().toLowerCase()) {
    throw new AppError("FORBIDDEN", "You can only change items you added.");
  }
  if (params.quantity <= 0) {
    await prisma.groupOrderItem.delete({ where: { id: item.id } });
  } else {
    await prisma.groupOrderItem.update({ where: { id: item.id }, data: { quantity: params.quantity } });
  }
  return getGroupOrderView({ code: group.code });
}

export async function removeGroupOrderItem(params: {
  code: string;
  itemId: string;
  memberName: string;
}): Promise<GroupOrderView> {
  return updateGroupOrderItem({ ...params, quantity: 0 });
}

/**
 * Host-only checkout step 1: rebuild the host's cart from all group items,
 * then run the normal preview guardrails and return a confirmation ID.
 */
export async function checkoutGroupOrder(params: {
  userId: string;
  code: string;
  acknowledgeBudgetOverride?: boolean;
}): Promise<PreviewOutput> {
  const group = await loadGroupRecord(params.code);
  if (group.hostUserId !== params.userId) {
    throw new AppError("FORBIDDEN", "Only the host can place this group order.");
  }
  if (group.status !== "OPEN") {
    throw new AppError("INVALID_INPUT", "This group order is no longer open.");
  }
  if (group.items.length === 0) {
    throw new AppError("CART_EMPTY", "No one has added any items yet. Share the link with your friends first.");
  }

  const aggregated = new Map<string, { dishId: string; quantity: number; pricePaise: number }>();
  for (const item of group.items) {
    const current = aggregated.get(item.dishId);
    const nextQuantity = (current?.quantity ?? 0) + item.quantity;
    if (nextQuantity > 20) {
      throw new AppError("INVALID_INPUT", `Group quantity for ${item.dish.name} cannot exceed 20.`);
    }
    aggregated.set(item.dishId, {
      dishId: item.dishId,
      quantity: nextQuantity,
      pricePaise: item.dish.pricePaise,
    });
  }

  const entries = [...aggregated.values()];
  const subtotalPaise = entries.reduce((sum, e) => sum + e.pricePaise * e.quantity, 0);
  const deliveryFeePaise = group.restaurant.baseDeliveryFeePaise;
  const totalPaise = subtotalPaise + deliveryFeePaise;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.cart.findFirst({ where: { userId: params.userId, status: "ACTIVE" } });
    if (existing) {
      await tx.orderConfirmation.updateMany({
        where: { cartId: existing.id, status: "PENDING" },
        data: { status: "INVALIDATED" },
      });
      await tx.cart.update({ where: { id: existing.id }, data: { status: "ABANDONED" } });
    }
    await tx.cart.create({
      data: {
        userId: params.userId,
        restaurantId: group.restaurantId,
        status: "ACTIVE",
        version: 1,
        subtotalPaise,
        deliveryFeePaise,
        taxPaise: 0,
        totalPaise,
        items: {
          create: entries.map((e) => ({
            dishId: e.dishId,
            quantity: e.quantity,
            unitPricePaise: e.pricePaise,
            lineTotalPaise: e.pricePaise * e.quantity,
          })),
        },
      },
    });
  });

  return previewOrder(
    params.userId,
    params.acknowledgeBudgetOverride === true ? { acknowledgeBudgetOverride: true } : {},
  );
}

/** Host-only checkout step 2: place using the exact preview confirmation ID. */
export async function confirmGroupOrder(params: {
  userId: string;
  code: string;
  confirmationId: string;
  highValueAcknowledged?: boolean;
}): Promise<GroupOrderView> {
  const group = await loadGroupRecord(params.code);
  if (group.hostUserId !== params.userId) {
    throw new AppError("FORBIDDEN", "Only the host can place this group order.");
  }
  if (group.status !== "OPEN") {
    throw new AppError("INVALID_INPUT", "This group order is no longer open.");
  }

  const order = await placeOrder(params.userId, {
    confirmationId: params.confirmationId,
    highValueAcknowledged: params.highValueAcknowledged,
  });

  await prisma.groupOrder.update({
    where: { id: group.id },
    data: { status: "PLACED", orderId: order.orderId },
  });

  return getGroupOrderView({ code: group.code, viewerUserId: params.userId });
}

/** Recent group orders hosted by this user, newest first. */
export async function listGroupOrdersForHost(params: {
  userId: string;
  limit?: number;
}): Promise<GroupOrderOutput[]> {
  const take = Math.max(1, Math.min(20, params.limit ?? 8));
  const groups = await prisma.groupOrder.findMany({
    where: { hostUserId: params.userId },
    include: groupInclude,
    orderBy: { createdAt: "desc" },
    take,
  });
  return groups.map((group) => serializeGroupOrder(group));
}
