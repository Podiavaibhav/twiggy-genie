import { randomUUID } from "node:crypto";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@twiggy/domain";
import type {
  CartOutput,
  OrderOutput,
  PreviewOutput,
  SearchRestaurantsInput,
  SearchRestaurantsOutput,
} from "@twiggy/contracts";
import {
  addToCart,
  allergenDisplayLabel,
  AppError,
  cancelOrder,
  getCartView,
  getCommerceConfig,
  getMenu,
  getOrder,
  isAppError,
  listOrders,
  placeOrder,
  previewOrder,
  removeCartItem,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  type ProfileRecord,
} from "@twiggy/commerce";
import {
  extractIntentConstraints,
  extractOrderNumber,
  extractSwapTargetTokens,
  hasOrderIntentVerb,
  isApprovalOnly,
  isCancelRequest,
  isDirectOrderRequest,
  isExplicitPlacementAffirmative,
  isNegative,
  isPreviewRequest,
  isSwapRequest,
  isTrackRequest,
  isUsualRequest,
  isVagueRequest,
  isViewCartRequest,
  matchRecommendation,
  parseQuantityChange,
  wantsLessSpicy,
  type ParsedConstraints,
} from "./intent";
import {
  labelForTool,
  type AgentEvent,
  type GenieState,
  type RecommendationItem,
} from "./types";

interface Ctx {
  userId: string;
  message: string;
  state: GenieState;
  profile: ProfileRecord;
}

type ToolRunResult<T> = { ok: boolean; data?: T; error?: AppError };

async function* speak(_ctx: Ctx, text: string): AsyncGenerator<AgentEvent> {
  yield { type: "text-delta", text };
}

async function* runToolStep<T>(
  toolName: string,
  input: Record<string, unknown>,
  fn: () => Promise<T>,
  summarize: (data: T) => string,
): AsyncGenerator<AgentEvent, ToolRunResult<T>, void> {
  const toolCallId = randomUUID();
  const label = labelForTool(toolName);
  const startedAt = Date.now();
  yield { type: "tool-call", toolCallId, toolName, label, input };
  try {
    const data = await fn();
    yield {
      type: "tool-result",
      toolCallId,
      toolName,
      label,
      ok: true,
      summary: summarize(data),
      durationMs: Date.now() - startedAt,
    };
    return { ok: true, data };
  } catch (err) {
    const appErr = isAppError(err)
      ? err
      : new AppError("INTERNAL_ERROR", "Something went wrong while running this step.");
    yield {
      type: "tool-result",
      toolCallId,
      toolName,
      label,
      ok: false,
      summary: `${appErr.code}: ${appErr.message}`,
      durationMs: Date.now() - startedAt,
    };
    return { ok: false, error: appErr };
  }
}

function summarizeCart(cart: CartOutput): string {
  if (cart.isEmpty) return "Cart is empty";
  return `${cart.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · total ₹${cart.total}`;
}

function summarizeSearch(res: SearchRestaurantsOutput): string {
  if (res.count === 0) return `No safe matches in ${res.appliedConstraints.city}`;
  return `${res.count} restaurant(s) with safe matches`;
}

function summarizePreview(p: PreviewOutput): string {
  return `Preview ready (not placed): total ₹${p.total}, ETA ${p.etaMinutes} min${
    p.requiresHighValueAcknowledgement ? ", high-value acknowledgement required" : ""
  }`;
}

function summarizeOrder(o: OrderOutput): string {
  return `Order ${o.publicOrderNumber}: ${o.status}, total ₹${o.total}`;
}

function summarizeMenu(menu: { dishes: unknown[] }): string {
  return `${menu.dishes.length} safe dish(es) on the menu`;
}

function clearPreview(state: GenieState): void {
  state.lastPreviewConfirmationId = undefined;
  state.lastPreviewExpiresAt = undefined;
  state.lastPreviewTotal = undefined;
  state.lastPreviewTurn = undefined;
  state.lastPreviewRequiresHighValue = false;
  state.awaitingHighValueAcknowledgement = false;
  state.highValueAcknowledged = false;
  state.pendingBudgetOverride = false;
  state.pendingBudgetRequiresHighValue = false;
  state.budgetOverrideApproved = false;
}

function profileBudgetRupees(profile: ProfileRecord): number {
  return Math.round(profile.defaultBudgetPaise / 100);
}

function numberWordOrInt(word: string): number {
  const map: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  };
  return map[word] ?? Number.parseInt(word, 10);
}

// ---------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------

interface PreviewRunOptions {
  placeImmediately?: boolean;
  highValueAcknowledged?: boolean;
  intro?: string;
}

async function* doPreview(
  ctx: Ctx,
  acknowledgeBudgetOverride: boolean,
  opts: PreviewRunOptions = {},
): AsyncGenerator<AgentEvent> {
  const input = acknowledgeBudgetOverride ? { acknowledgeBudgetOverride: true } : {};
  const traceInput: Record<string, unknown> = acknowledgeBudgetOverride
    ? { acknowledgeBudgetOverride: true }
    : {};
  const res = yield* runToolStep(
    "preview_order",
    traceInput,
    () => previewOrder(ctx.userId, input),
    summarizePreview,
  );

  if (!res.ok) {
    const err = res.error!;
    if (err.code === "BUDGET_EXCEEDED") {
      const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
      const total = Number(err.details?.total ?? 0);
      const overHigh = total > threshold;
      clearPreviewKeepPending(ctx.state);
      ctx.state.pendingBudgetOverride = true;
      ctx.state.pendingBudgetRequiresHighValue = overHigh;
      ctx.state.stage = "NEEDS_CLARIFICATION";
      const highNote = overHigh
        ? ` This total is also above the ₹${threshold} high-value threshold; your yes will be the high-value acknowledgement and will place it.`
        : "";
      yield* speak(
        ctx,
        `Your total is ₹${total}, above your budget of ₹${err.details?.budget ?? ""}.${highNote} Say "yes" and I'll place this order anyway, for this order only — your profile budget stays the same. Say "no" to change it.`,
      );
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    if (err.code === "CART_EMPTY") {
      if (ctx.state.lastRecommendations.length > 0) {
        ctx.state.stage = "RECOMMENDING";
        yield* speak(
          ctx,
          "Your cart is empty. Which recommendation would you like to add? For example, say \"order the first one\" or the dish name.",
        );
      } else {
        ctx.state.stage = "NEEDS_CLARIFICATION";
        yield* speak(
          ctx,
          "Your cart is waiting for something good. Tell me what you're craving and I'll find something that fits your restrictions.",
        );
      }
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    ctx.state.stage = "IDLE";
    yield* speak(ctx, `I couldn't prepare your order preview: ${err.message}`);
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const p = res.data!;
  ctx.state.lastPreviewConfirmationId = p.confirmationId;
  ctx.state.lastPreviewExpiresAt = p.expiresAt;
  ctx.state.lastPreviewTotal = p.total;
  ctx.state.lastPreviewTurn = ctx.state.turnCount;
  ctx.state.lastPreviewRequiresHighValue = p.requiresHighValueAcknowledgement;
  ctx.state.highValueAcknowledged = Boolean(
    opts.highValueAcknowledged && p.requiresHighValueAcknowledgement,
  );
  ctx.state.awaitingHighValueAcknowledgement = false;
  ctx.state.pendingBudgetOverride = false;
  ctx.state.pendingBudgetRequiresHighValue = false;
  ctx.state.stage = "AWAITING_CONFIRMATION";

  yield { type: "card", kind: "cart-preview", data: { ...p } };
  yield { type: "state", stage: ctx.state.stage };

  if (opts.placeImmediately) {
    yield* doPlace(ctx);
    return;
  }

  const itemsStr = p.items.map((i) => `${i.quantity} × ${i.name}`).join(", ");
  const highValueNote = p.requiresHighValueAcknowledgement
    ? ` This total is above the ₹${p.highValueThreshold} high-value threshold.`
    : "";
  const intro = opts.intro ?? `Your order from ${p.restaurant.name}:`;
  yield* speak(
    ctx,
    `${intro} ${itemsStr}. Subtotal ₹${p.subtotal}, delivery ₹${p.deliveryFee}, total ₹${p.total}, ETA about ${p.etaMinutes} min.${highValueNote} Say "yes" and I'll place it.`,
  );
}

function clearPreviewKeepPending(state: GenieState): void {
  state.lastPreviewConfirmationId = undefined;
  state.lastPreviewExpiresAt = undefined;
  state.lastPreviewTotal = undefined;
  state.lastPreviewTurn = undefined;
  state.lastPreviewRequiresHighValue = false;
  state.awaitingHighValueAcknowledgement = false;
  state.highValueAcknowledged = false;
  state.pendingBudgetRequiresHighValue = false;
  state.budgetOverrideApproved = false;
}

async function* doPlace(ctx: Ctx): AsyncGenerator<AgentEvent> {
  const confirmationId = ctx.state.lastPreviewConfirmationId;
  if (!confirmationId) {
    ctx.state.stage = "CART_READY";
    yield* speak(
      ctx,
      'There is no active preview yet. Say "looks good" or "review my order" and I will prepare one for you to confirm.',
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }
  if (ctx.state.lastPreviewExpiresAt && new Date(ctx.state.lastPreviewExpiresAt).getTime() <= Date.now()) {
    yield* speak(ctx, "Your preview expired. I'll refresh the total before you confirm.");
    const override = ctx.state.budgetOverrideApproved;
    clearPreview(ctx.state);
    yield* doPreview(ctx, override);
    return;
  }

  const highValue = ctx.state.highValueAcknowledged;
  const res = yield* runToolStep(
    "place_order",
    { highValueAcknowledged: highValue },
    () => placeOrder(ctx.userId, { confirmationId, highValueAcknowledged: highValue }),
    summarizeOrder,
  );

  if (!res.ok) {
    const err = res.error!;
    if (
      ["CONFIRMATION_EXPIRED", "CART_CHANGED", "PROFILE_CHANGED", "CONFIRMATION_INVALID", "CONFIRMATION_ALREADY_USED"].includes(
        err.code,
      )
    ) {
      const override = ctx.state.budgetOverrideApproved;
      yield* speak(ctx, `${err.message} I'll refresh your preview now.`);
      clearPreview(ctx.state);
      yield* doPreview(ctx, override);
      return;
    }
    if (err.code === "HIGH_VALUE_ACK_REQUIRED") {
      ctx.state.highValueAcknowledged = false;
      ctx.state.stage = "AWAITING_CONFIRMATION";
      yield* speak(
        ctx,
        `This order total is ₹${ctx.state.lastPreviewTotal ?? ""}, above the high-value threshold. Say "yes" once and I'll place it — that confirms the high-value order.`,
      );
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    if (err.code === "BUDGET_EXCEEDED") {
      const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
      const total = Number(err.details?.total ?? ctx.state.lastPreviewTotal ?? 0);
      const overHigh = total > threshold;
      ctx.state.pendingBudgetOverride = true;
      ctx.state.pendingBudgetRequiresHighValue = overHigh;
      ctx.state.stage = "NEEDS_CLARIFICATION";
      const highNote = overHigh
        ? ` It is also above the ₹${threshold} high-value threshold; your yes will be the high-value acknowledgement and will place it.`
        : "";
      yield* speak(
        ctx,
        `This order is ₹${total}, above your budget of ₹${err.details?.budget ?? ""}.${highNote} Say "yes" and I'll place it anyway, for this order only.`,
      );
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    ctx.state.stage = "AWAITING_CONFIRMATION";
    yield* speak(ctx, `I couldn't place the order: ${err.message}`);
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const order = res.data!;
  clearPreview(ctx.state);
  ctx.state.stage = "ORDER_PLACED";
  ctx.state.lastOrderId = order.orderId;
  ctx.state.lastRecommendations = [];
  ctx.state.selectedDishIds = [];
  ctx.state.lastSelectedDishId = undefined;
  ctx.state.constraints = { allergens: [], cuisines: [] };

  yield { type: "card", kind: "order-success", data: { order } };
  yield { type: "state", stage: ctx.state.stage };
  yield* speak(
    ctx,
    `Order placed! Order ${order.publicOrderNumber} from ${order.restaurant.name}: ${order.items
      .map((i) => `${i.quantity} × ${i.dishName}`)
      .join(", ")}. Total ₹${order.total}, ETA about ${order.estimatedDeliveryMinutes} min. This is a simulated demo order — no real restaurant received it. Current status: ${order.status}. Say "track my order" anytime for updates.`,
  );
}

interface AddDishOptions {
  /** Build the preview in this same turn and ask ONE confirmation. Default true. */
  autoPreview?: boolean;
  /** Place immediately after a preview when this turn's confirmation already covered it. */
  placeAfterPreview?: boolean;
  highValueAcknowledged?: boolean;
  budgetOverrideApproved?: boolean;
  quiet?: boolean;
}

async function* doAddDish(
  ctx: Ctx,
  dishId: string,
  quantity: number,
  replaceExistingRestaurant = false,
  opts: AddDishOptions = {},
): AsyncGenerator<AgentEvent, boolean> {
  const input = {
    dishId,
    quantity,
    ...(replaceExistingRestaurant ? { replaceExistingRestaurant: true } : {}),
  };
  const res = yield* runToolStep(
    "add_to_cart",
    input,
    () => addToCart({ userId: ctx.userId, input }),
    summarizeCart,
  );

  if (!res.ok) {
    const err = res.error!;
    if (err.code === "CART_RESTAURANT_MISMATCH") {
      const rec = ctx.state.lastRecommendations.find((r) => r.dishId === dishId);
      const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
      const budget = profileBudgetRupees(ctx.profile);
      const estimatedTotal = rec ? rec.price * quantity + rec.deliveryFee : undefined;
      const overBudget = estimatedTotal !== undefined && estimatedTotal > budget;
      const overHigh = estimatedTotal !== undefined && estimatedTotal > threshold;
      const oneConfirm = opts.autoPreview !== false && rec !== undefined;
      clearPreview(ctx.state);
      ctx.state.pendingSwitch = {
        dishId,
        quantity,
        autoPlace: oneConfirm,
        budgetOverrideApproved: overBudget,
        highValueAcknowledged: overHigh,
      };
      ctx.state.stage = "NEEDS_CLARIFICATION";
      if (oneConfirm && rec && estimatedTotal !== undefined) {
        const budgetNote = overBudget
          ? ` That is above your ₹${budget} budget; your yes approves going over budget for this order only.`
          : "";
        const highNote = overHigh
          ? ` It is also above the ₹${threshold} high-value threshold; your yes is the high-value acknowledgement and places it.`
          : "";
        yield* speak(
          ctx,
          `Your cart has items from another restaurant. Say "yes" and I'll replace it with ${quantity} × ${rec.name} from ${rec.restaurantName} and place the order — about ₹${estimatedTotal}, ETA ~${rec.etaMinutes} min.${budgetNote}${highNote} Say "no" to keep your current cart.`,
        );
      } else {
        yield* speak(
          ctx,
          `Your cart already has items from another restaurant. Say "yes" and I'll replace your cart with this dish's restaurant.`,
        );
      }
      yield { type: "state", stage: ctx.state.stage };
      return false;
    }
    if (err.code === "DIET_CONSTRAINT_VIOLATION" || err.code === "ALLERGEN_CONSTRAINT_VIOLATION") {
      yield* speak(ctx, `I can't add that dish: ${err.message} I won't add something that conflicts with your restrictions.`);
    } else {
      yield* speak(ctx, `I couldn't add that dish: ${err.message}`);
    }
    return false;
  }

  const cart = res.data!;
  const preserveBudgetOverride = opts.budgetOverrideApproved ?? false;
  clearPreview(ctx.state);
  ctx.state.pendingSwitch = undefined;
  ctx.state.stage = "CART_READY";
  ctx.state.lastSelectedDishId = dishId;
  yield { type: "card", kind: "cart", data: { cart } };
  yield { type: "state", stage: ctx.state.stage };

  if (opts.autoPreview !== false) {
    yield* doPreview(ctx, preserveBudgetOverride, {
      placeImmediately: opts.placeAfterPreview,
      highValueAcknowledged: opts.highValueAcknowledged,
    });
    return true;
  }

  if (!opts.quiet) {
    const added = cart.items.find((i) => i.dishId === dishId);
    yield* speak(
      ctx,
      `Added ${added ? `${added.quantity} × ${added.name}` : "the dish"} to your cart. Cart total is ₹${cart.total}.`,
    );
  }
  return true;
}

function findCartItemByText(
  items: CartOutput["items"],
  text: string,
): CartOutput["items"][number] | undefined {
  if (items.length === 0) return undefined;
  const tokens = extractSwapTargetTokens(text).filter((t) => t.length > 2 && Number.isNaN(Number(t)));
  if (tokens.length === 0) return undefined;
  const scored = items.map((item) => {
    const nameTokens = item.name.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    const score = tokens.reduce(
      (acc, tok) =>
        acc + (nameTokens.some((nt) => nt === tok || nt.includes(tok) || tok.includes(nt)) ? 1 : 0),
      0,
    );
    return { item, score };
  });
  const best = Math.max(...scored.map((s) => s.score));
  if (best === 0) return undefined;
  const winners = scored.filter((s) => s.score === best);
  return winners.length === 1 ? winners[0]!.item : undefined;
}

async function* doQuantityChange(ctx: Ctx, quantity: number): AsyncGenerator<AgentEvent> {
  const viewRes = yield* runToolStep(
    "view_cart",
    {},
    () => getCartView(ctx.userId),
    summarizeCart,
  );
  if (!viewRes.ok) {
    yield* speak(ctx, `I couldn't read your cart: ${viewRes.error!.message}`);
    return;
  }
  const cart = viewRes.data!;
  if (cart.isEmpty) {
    ctx.state.stage = "NEEDS_CLARIFICATION";
    yield* speak(
      ctx,
      `Your cart is empty, so I'm not sure what to make it. What would you like to order?`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  let target: CartOutput["items"][number] | undefined =
    cart.items.length === 1 ? cart.items[0] : findCartItemByText(cart.items, ctx.message);
  if (!target && ctx.state.lastSelectedDishId) {
    target = cart.items.find((i) => i.dishId === ctx.state.lastSelectedDishId);
  }
  if (!target) {
    ctx.state.stage = "NEEDS_CLARIFICATION";
    yield* speak(
      ctx,
      `Which item should I set to ${quantity}? Your cart has: ${cart.items
        .map((i) => i.name)
        .join(", ")}.`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const res = yield* runToolStep(
    "update_cart_item",
    { itemId: target.itemId, quantity },
    () => updateCartItem({ userId: ctx.userId, itemId: target.itemId, quantity }),
    summarizeCart,
  );
  if (!res.ok) {
    yield* speak(ctx, `I couldn't update the quantity: ${res.error!.message}`);
    return;
  }
  const updated = res.data!;
  clearPreview(ctx.state);
  ctx.state.stage = "CART_READY";
  ctx.state.lastSelectedDishId = target.dishId;
  yield { type: "card", kind: "cart", data: { cart: updated } };
  yield { type: "state", stage: ctx.state.stage };
  yield* doPreview(ctx, false);
}

async function* doSwap(ctx: Ctx): AsyncGenerator<AgentEvent> {
  const viewRes = yield* runToolStep("view_cart", {}, () => getCartView(ctx.userId), summarizeCart);
  if (!viewRes.ok) {
    yield* speak(ctx, `I couldn't read your cart: ${viewRes.error!.message}`);
    return;
  }
  const cart = viewRes.data!;
  if (cart.isEmpty || !cart.restaurant) {
    ctx.state.stage = "NEEDS_CLARIFICATION";
    yield* speak(ctx, "Your cart is empty, so there's nothing to swap yet. What would you like to order?");
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  let target: CartOutput["items"][number] | undefined = findCartItemByText(cart.items, ctx.message);
  if (!target && ctx.state.lastSelectedDishId) {
    target = cart.items.find((i) => i.dishId === ctx.state.lastSelectedDishId);
  }
  if (!target && cart.items.length === 1) target = cart.items[0];
  if (!target) {
    ctx.state.stage = "NEEDS_CLARIFICATION";
    yield* speak(
      ctx,
      `Which item would you like to swap? Your cart has: ${cart.items.map((i) => i.name).join(", ")}.`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const lessSpicy = wantsLessSpicy(ctx.message);

  if (!lessSpicy) {
    // Generic swap: recommend safe alternatives and ask which one to swap in.
    const tokens = extractSwapTargetTokens(ctx.message);
    const query = tokens.join(" ") || undefined;
    const searchInput: SearchRestaurantsInput = { limit: 5, ...(query ? { query } : {}) };
    const searchRes = yield* runToolStep(
      "search_restaurants",
      { ...searchInput },
      () => searchRestaurants({ userId: ctx.userId, input: searchInput }),
      summarizeSearch,
    );
    if (!searchRes.ok) {
      yield* speak(ctx, `I couldn't search for replacements: ${searchRes.error!.message}`);
      return;
    }
    const data = searchRes.data!;
    const recs: RecommendationItem[] = [];
    for (const r of data.restaurants) {
      for (const d of r.matchingDishes) {
        if (recs.length >= 5) break;
        recs.push({
          dishId: d.dishId,
          restaurantId: r.restaurantId,
          name: d.name,
          restaurantName: r.name,
          price: d.price,
          deliveryFee: r.deliveryFee,
          etaMinutes: d.etaMinutes,
          diet: d.diet,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          isJainFriendly: d.isJainFriendly,
          rating: d.rating,
          why: [`₹${d.price}`, `spice ${d.spiceLevel}/5`, `ETA ~${d.etaMinutes} min`],
        });
      }
      if (recs.length >= 5) break;
    }
    ctx.state.lastRecommendations = recs;
    ctx.state.selectedDishIds = recs.map((r) => r.dishId);
    if (recs.length === 0) {
      ctx.state.stage = "CART_READY";
      yield* speak(
        ctx,
        "I couldn't find a safe replacement that meets all your restrictions. I won't swap in something that might be unsafe.",
      );
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    ctx.state.stage = "RECOMMENDING";
    yield { type: "card", kind: "recommendations", data: { recommendations: recs } };
    yield { type: "state", stage: ctx.state.stage };
    yield* speak(
      ctx,
      `I found ${recs.length} safe alternative${recs.length === 1 ? "" : "s"}: ${recs
        .slice(0, 3)
        .map((r, i) => `${i + 1}. ${r.name} at ${r.restaurantName} — ₹${r.price}`)
        .join("; ")}. Tell me which one to add — if it's from another restaurant I'll confirm before switching your cart.`,
    );
    return;
  }

  // Less-spicy swap: look for a milder dish at the same restaurant first.
  const menuRes = yield* runToolStep(
    "get_menu",
    { restaurantId: cart.restaurant.restaurantId },
    () => getMenu({ userId: ctx.userId, input: { restaurantId: cart.restaurant!.restaurantId } }),
    summarizeMenu,
  );
  if (!menuRes.ok) {
    yield* speak(ctx, `I couldn't check the menu: ${menuRes.error!.message}`);
    return;
  }
  const menu = menuRes.data!;
  const targetDish = menu.dishes.find((d) => d.dishId === target.dishId);
  if (!targetDish) {
    yield* speak(ctx, "I couldn't find that dish on the current menu.");
    return;
  }
  if (targetDish.spiceLevel <= 0) {
    ctx.state.stage = "CART_READY";
    yield* speak(
      ctx,
      `${target.name} is already at the mildest spice level (0/5). Would you like me to swap it for something else instead?`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const maxSpice = Math.max(0, targetDish.spiceLevel - 1);
  const sameRestaurantCandidates = menu.dishes
    .filter((d) => d.dishId !== targetDish.dishId && d.isAvailable && d.spiceLevel <= maxSpice)
    .sort(
      (a, b) =>
        a.spiceLevel - b.spiceLevel ||
        b.rating - a.rating ||
        a.price - b.price ||
        a.dishId.localeCompare(b.dishId),
    );

  const swapInSameRestaurant = async function* (cand: (typeof menu.dishes)[number]): AsyncGenerator<AgentEvent, boolean> {
    const rem = yield* runToolStep(
      "remove_cart_item",
      { itemId: target!.itemId },
      () => removeCartItem({ userId: ctx.userId, itemId: target!.itemId }),
      summarizeCart,
    );
    if (!rem.ok) {
      yield* speak(ctx, `I couldn't remove ${target!.name}: ${rem.error!.message}`);
      return false;
    }
    const add = yield* runToolStep(
      "add_to_cart",
      { dishId: cand.dishId, quantity: target!.quantity },
      () =>
        addToCart({
          userId: ctx.userId,
          input: { dishId: cand.dishId, quantity: target!.quantity },
        }),
      summarizeCart,
    );
    if (!add.ok) {
      yield* speak(ctx, `I couldn't add the replacement: ${add.error!.message}`);
      return false;
    }
    const updated = add.data!;
    clearPreview(ctx.state);
    ctx.state.stage = "CART_READY";
    ctx.state.lastSelectedDishId = cand.dishId;
    yield { type: "card", kind: "cart", data: { cart: updated } };
    yield { type: "state", stage: ctx.state.stage };
    yield* speak(
      ctx,
      `Swapped ${target!.name} for ${cand.name} (spice level ${cand.spiceLevel}/5, ₹${cand.price}) from ${menu.restaurant.name}.`,
    );
    yield* doPreview(ctx, false);
    return true;
  };

  if (sameRestaurantCandidates.length > 0) {
    yield* swapInSameRestaurant(sameRestaurantCandidates[0]!);
    return;
  }

  // No milder safe option at this restaurant: search across all restaurants.
  const searchRes = yield* runToolStep(
    "search_restaurants",
    { maxSpiceLevel: maxSpice },
    () =>
      searchRestaurants({
        userId: ctx.userId,
        input: { maxSpiceLevel: maxSpice } as SearchRestaurantsInput,
      }),
    summarizeSearch,
  );
  if (!searchRes.ok) {
    yield* speak(ctx, `I couldn't search for alternatives: ${searchRes.error!.message}`);
    return;
  }
  const data = searchRes.data!;
  const flat: Array<{
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    price: number;
    spiceLevel: number;
  }> = [];
  for (const r of data.restaurants) {
    for (const d of r.matchingDishes) {
      if (flat.length >= 5) break;
      if (d.dishId === targetDish.dishId) continue;
      if (d.spiceLevel > maxSpice) continue;
      flat.push({
        dishId: d.dishId,
        name: d.name,
        restaurantId: r.restaurantId,
        restaurantName: r.name,
        price: d.price,
        spiceLevel: d.spiceLevel,
      });
    }
    if (flat.length >= 5) break;
  }

  if (flat.length === 0) {
    ctx.state.stage = "CART_READY";
    yield* speak(
      ctx,
      `I couldn't find a safer, less spicy dish that meets all your diet and allergen restrictions. I won't swap in something that might be unsafe. You can keep ${target.name} or change your cart another way.`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const cand = flat[0]!;
  const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
  const budget = profileBudgetRupees(ctx.profile);
  const estimatedTotal = Math.max(
    0,
    cart.total - target.unitPrice * target.quantity + cand.price * target.quantity,
  );
  const overBudget = estimatedTotal > budget;
  const overHigh = estimatedTotal > threshold;
  clearPreview(ctx.state);
  ctx.state.pendingSwap = {
    targetItemId: target.itemId,
    targetName: target.name,
    quantity: target.quantity,
    candidateDishId: cand.dishId,
    candidateName: cand.name,
    candidateRestaurantName: cand.restaurantName,
    candidatePrice: cand.price,
    candidateSpice: cand.spiceLevel,
    estimatedTotal,
    budgetOverrideApproved: overBudget,
    highValueAcknowledged: overHigh,
  };
  ctx.state.stage = "NEEDS_CLARIFICATION";
  const budgetNote = overBudget
    ? ` That is above your ₹${budget} budget; your yes approves going over budget for this order only.`
    : "";
  const highNote = overHigh
    ? ` It is also above the ₹${threshold} high-value threshold; your yes is the high-value acknowledgement and places it.`
    : "";
  yield* speak(
    ctx,
    `I couldn't find a milder safe option at ${menu.restaurant.name}. I can swap it for ${cand.name} at ${cand.restaurantName} (₹${cand.price}, spice ${cand.spiceLevel}/5) — about ₹${estimatedTotal} total.${budgetNote}${highNote} Say "yes" and I'll replace your cart and place the order. Say "no" to keep your current cart.`,
  );
  yield { type: "state", stage: ctx.state.stage };
  void swapInSameRestaurant;
}

async function* doTrack(ctx: Ctx): AsyncGenerator<AgentEvent> {
  const extracted = extractOrderNumber(ctx.message);
  const reference = extracted ?? ctx.state.lastOrderId;
  const input: { orderId?: string; publicOrderNumber?: string } = {};
  if (reference) {
    if (/^TG-/i.test(reference)) input.publicOrderNumber = reference.toUpperCase();
    else input.orderId = reference;
  } else {
    const list = await listOrders(ctx.userId, { limit: 1 });
    if (list.length === 0) {
      ctx.state.stage = "IDLE";
      yield* speak(ctx, "You don't have any orders yet. Tell me what you'd like to order and I'll help.");
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    input.orderId = list[0]!.orderId;
  }

  const res = yield* runToolStep(
    "track_order",
    input,
    () => trackOrder(ctx.userId, input),
    summarizeOrder,
  );
  if (!res.ok) {
    yield* speak(ctx, `I couldn't find that order: ${res.error!.message}`);
    return;
  }
  const order = res.data!;
  ctx.state.stage = "TRACKING";
  ctx.state.lastOrderId = order.orderId;
  yield { type: "card", kind: "order-status", data: { order } };
  yield { type: "state", stage: ctx.state.stage };

  const timeline = order.timeline
    .map((e) => `${ORDER_STATUS_LABELS[e.toStatus as OrderStatus] ?? e.toStatus}`)
    .join(" → ");
  yield* speak(
    ctx,
    `Order ${order.publicOrderNumber} from ${order.restaurant.name} is ${order.status}. Total ₹${order.total}. Timeline: ${timeline}. This is a simulated demo order.`,
  );
}

interface UsualRunOptions {
  placeAfterPreview?: boolean;
  budgetOverrideApproved?: boolean;
  highValueAcknowledged?: boolean;
}

async function* doUsual(
  ctx: Ctx,
  replaceCart = false,
  opts: UsualRunOptions = {},
): AsyncGenerator<AgentEvent> {
  // Preference memory: reuse the user's latest non-cancelled order (prefer DELIVERED).
  const pastRes = yield* runToolStep(
    "list_past_orders",
    { limit: 5 },
    async () => {
      const orders = await listOrders(ctx.userId, { limit: 10 });
      const usable = orders.filter(
        (o) => o.status !== "CANCELLED" && o.items.some((i) => Boolean(i.dishId)),
      );
      return usable.find((o) => o.status === "DELIVERED") ?? usable[0] ?? null;
    },
    (o) => (o ? `past order ${o.publicOrderNumber} from ${o.restaurant.name}` : "no past orders"),
  );
  if (!pastRes.ok) {
    yield* speak(ctx, `I couldn't read your past orders: ${pastRes.error!.message}`);
    return;
  }
  const past = pastRes.data;
  if (!past) {
    ctx.state.stage = "NEEDS_CLARIFICATION";
    const question =
      "I don't have a past order saved for you yet. What would you like to order? After you place an order, I can repeat it next time.";
    yield {
      type: "card",
      kind: "clarification",
      data: {
        question,
        suggestions: ["Something spicy and vegetarian under ₹300.", "A dessert under ₹150."],
      },
    };
    yield* speak(ctx, question);
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const items = past.items
    .filter((i): i is typeof i & { dishId: string } => Boolean(i.dishId))
    .map((i) => ({ dishId: i.dishId, name: i.dishName, quantity: Math.min(20, Math.max(1, i.quantity)) }));
  if (items.length === 0) {
    ctx.state.stage = "NEEDS_CLARIFICATION";
    yield* speak(ctx, "Your last order has no saved dish IDs, so I can't repeat it automatically. What would you like instead?");
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const cartRes = yield* runToolStep("view_cart", {}, () => getCartView(ctx.userId), summarizeCart);
  if (!cartRes.ok) {
    yield* speak(ctx, `I couldn't read your cart: ${cartRes.error!.message}`);
    return;
  }
  const currentCart = cartRes.data!;
  if (
    !replaceCart &&
    !currentCart.isEmpty &&
    currentCart.restaurant &&
    currentCart.restaurant.restaurantId !== past.restaurant.restaurantId
  ) {
    const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
    const budget = profileBudgetRupees(ctx.profile);
    const estimatedTotal = past.total;
    const overBudget = estimatedTotal > budget;
    const overHigh = estimatedTotal > threshold;
    ctx.state.pendingUsual = {
      orderId: past.orderId,
      restaurantId: past.restaurant.restaurantId,
      restaurantName: past.restaurant.name,
      publicOrderNumber: past.publicOrderNumber,
      items,
      estimatedTotal,
      budgetOverrideApproved: overBudget,
      highValueAcknowledged: overHigh,
    };
    ctx.state.stage = "NEEDS_CLARIFICATION";
    const budgetNote = overBudget
      ? ` That is above your ₹${budget} budget; your yes approves going over budget for this order only.`
      : "";
    const highNote = overHigh
      ? ` It is also above the ₹${threshold} high-value threshold; your yes is the high-value acknowledgement and places it.`
      : "";
    yield* speak(
      ctx,
      `Your usual is from ${past.restaurant.name} (${items
        .map((i) => `${i.quantity} × ${i.name}`)
        .join(", ")}), last total ₹${estimatedTotal}. Your cart already has items from ${currentCart.restaurant.name}. Say "yes" and I'll replace it with your usual and place the order.${budgetNote}${highNote} Say "no" to keep your current cart.`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const added: string[] = [];
  const failed: string[] = [];
  let lastCart: CartOutput | null = null;
  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx]!;
    const input = {
      dishId: item.dishId,
      quantity: item.quantity,
      ...(replaceCart && idx === 0 ? { replaceExistingRestaurant: true } : {}),
    };
    const res = yield* runToolStep(
      "add_to_cart",
      input,
      () => addToCart({ userId: ctx.userId, input }),
      summarizeCart,
    );
    if (res.ok && res.data) {
      lastCart = res.data;
      added.push(`${item.quantity} × ${item.name}`);
    } else {
      failed.push(`${item.name}: ${res.error?.message ?? "could not add"}`);
    }
  }

  if (!lastCart || added.length === 0) {
    ctx.state.stage = "CART_READY";
    yield* speak(
      ctx,
      `I couldn't add your usual from ${past.restaurant.name}. ${failed.join(" ")} Nothing was ordered — I won't add something that breaks your diet, allergens or availability rules.`,
    );
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  clearPreview(ctx.state);
  ctx.state.pendingUsual = undefined;
  ctx.state.lastSelectedDishId = items[0]!.dishId;
  ctx.state.stage = "CART_READY";
  yield { type: "card", kind: "cart", data: { cart: lastCart } };
  yield { type: "state", stage: ctx.state.stage };
  if (failed.length > 0) {
    yield* speak(ctx, `I couldn't add: ${failed.join(" ")}.`);
  }
  yield* doPreview(ctx, Boolean(opts.budgetOverrideApproved), {
    placeImmediately: opts.placeAfterPreview,
    highValueAcknowledged: opts.highValueAcknowledged,
    intro: `Your usual from ${past.restaurant.name}:`,
  });
}

async function* doCancel(ctx: Ctx): AsyncGenerator<AgentEvent> {
  let reference = extractOrderNumber(ctx.message) ?? ctx.state.lastOrderId;
  if (!reference) {
    const list = await listOrders(ctx.userId, { limit: 1 });
    if (list.length === 0) {
      ctx.state.stage = "IDLE";
      yield* speak(ctx, "You don't have an order to cancel.");
      yield { type: "state", stage: ctx.state.stage };
      return;
    }
    reference = list[0]!.orderId;
  }
  if (/^TG-/i.test(reference)) {
    try {
      const found = await getOrder(ctx.userId, reference);
      reference = found.orderId;
    } catch (err) {
      yield* speak(ctx, `I couldn't find that order: ${isAppError(err) ? err.message : "not found"}`);
      return;
    }
  }

  const res = yield* runToolStep(
    "cancel_order",
    { orderId: reference },
    () => cancelOrder(ctx.userId, { orderId: reference! }),
    summarizeOrder,
  );
  if (!res.ok) {
    yield* speak(ctx, `I couldn't cancel that order: ${res.error!.message}`);
    return;
  }
  const order = res.data!;
  ctx.state.stage = "TRACKING";
  ctx.state.lastOrderId = order.orderId;
  yield { type: "card", kind: "order-status", data: { order } };
  yield { type: "state", stage: ctx.state.stage };
  yield* speak(
    ctx,
    `Order ${order.publicOrderNumber} is now ${order.status}. This is a simulated demo order.`,
  );
}

async function* doSearch(ctx: Ctx, parsed: ParsedConstraints): AsyncGenerator<AgentEvent> {
  const directOrder = isDirectOrderRequest(ctx.message);
  const searchInput: SearchRestaurantsInput = { limit: 5 };
  if (parsed.diet) searchInput.diet = parsed.diet;
  if (parsed.allergens.length > 0) searchInput.excludeAllergens = parsed.allergens;
  if (parsed.maxTotalBudget !== undefined) searchInput.maxTotalBudget = parsed.maxTotalBudget;
  if (parsed.maxEtaMinutes !== undefined) searchInput.maxEtaMinutes = parsed.maxEtaMinutes;
  if (parsed.spiceLevel !== undefined) searchInput.spiceLevel = parsed.spiceLevel;
  if (parsed.maxSpiceLevel !== undefined) searchInput.maxSpiceLevel = parsed.maxSpiceLevel;
  if (parsed.cuisines.length > 0) searchInput.cuisine = parsed.cuisines;
  if (parsed.query) searchInput.query = parsed.query;

  ctx.state.stage = "SEARCHING";
  yield { type: "state", stage: ctx.state.stage };

  const res = yield* runToolStep(
    "search_restaurants",
    { ...searchInput },
    () => searchRestaurants({ userId: ctx.userId, input: searchInput }),
    summarizeSearch,
  );
  if (!res.ok) {
    ctx.state.stage = "ERROR";
    yield* speak(ctx, `I couldn't search right now: ${res.error!.message}`);
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  let data = res.data!;
  let missingQuery: string | undefined;
  let missingCuisines: string[] | undefined;
  // If the exact dish, restaurant or cuisine is not available in this city,
  // keep every safety constraint (diet, allergens, budget, ETA) and offer safe
  // alternatives instead of a dead end.
  const hasCuisineFilter = Boolean(searchInput.cuisine && searchInput.cuisine.length > 0);
  if (data.count === 0 && (searchInput.query || hasCuisineFilter)) {
    const fallbackInput: SearchRestaurantsInput = { ...searchInput };
    const droppedQuery = fallbackInput.query;
    const droppedCuisines = fallbackInput.cuisine;
    delete fallbackInput.query;
    delete fallbackInput.cuisine;
    const fallback = yield* runToolStep(
      "search_restaurants",
      {
        ...fallbackInput,
        note: `broadened: no exact match${droppedQuery ? ` for "${droppedQuery}"` : ""}${droppedCuisines && droppedCuisines.length > 0 ? ` in ${droppedCuisines.join("/")}` : ""}`,
      },
      () => searchRestaurants({ userId: ctx.userId, input: fallbackInput }),
      summarizeSearch,
    );
    if (fallback.ok && fallback.data && fallback.data.count > 0) {
      data = fallback.data;
      missingQuery = droppedQuery;
      missingCuisines = droppedCuisines;
    }
  }
  const ac = data.appliedConstraints;
  const qty = parsed.quantity ?? parsed.partySize ?? 1;

  ctx.state.constraints = {
    city: ac.city,
    diet: ac.diet,
    allergens: ac.excludedAllergens,
    maxTotalBudget: ac.maxTotalBudget ?? undefined,
    maxEtaMinutes: ac.maxEtaMinutes ?? undefined,
    spiceLevel: ac.spiceLevel ?? undefined,
    maxSpiceLevel: parsed.maxSpiceLevel,
    cuisines: parsed.cuisines,
    query: ac.query ?? missingQuery ?? undefined,
    quantity: qty > 1 ? qty : undefined,
    partySize: parsed.partySize,
  };

  if (data.count === 0) {
    ctx.state.lastRecommendations = [];
    ctx.state.selectedDishIds = [];
    ctx.state.stage = "NEEDS_CLARIFICATION";
    const bits: string[] = [];
    bits.push(
      ac.diet === "veg"
        ? "vegetarian"
        : ac.diet === "nonveg"
          ? "non-veg"
          : ac.diet === "jain"
            ? "Jain"
            : "eggetarian",
    );
    for (const a of ac.excludedAllergens) bits.push(`no ${allergenDisplayLabel(a)}`);
    if (ac.maxTotalBudget != null) bits.push(`under ₹${ac.maxTotalBudget}`);
    if (ac.maxEtaMinutes != null) bits.push(`ETA under ${ac.maxEtaMinutes} min`);
    if (ac.spiceLevel != null) bits.push(`spice level ${ac.spiceLevel}+`);
    const queryText = ac.query ? ` for "${ac.query}"` : "";
    const message = `I couldn't find a dish in ${ac.city}${queryText} that meets all your restrictions (${bits.join(
      ", ",
    )}). I won't recommend or add anything that might break your diet or allergen safety. You could widen your budget or ETA, or try a different cuisine.`;
    yield { type: "card", kind: "clarification", data: { question: message, noSafeMatch: true } };
    yield* speak(ctx, message);
    yield { type: "state", stage: ctx.state.stage };
    return;
  }

  const recs: RecommendationItem[] = [];
  for (const r of data.restaurants) {
    for (const d of r.matchingDishes) {
      if (recs.length >= 5) break;
      const why: string[] = [];
      why.push(
        d.diet === "veg" ? "vegetarian" : d.diet === "eggetarian" ? "eggetarian" : "non-vegetarian",
      );
      if (d.isJainFriendly) why.push("Jain-friendly");
      if (ac.excludedAllergens.length > 0) {
        why.push("no " + ac.excludedAllergens.map(allergenDisplayLabel).join(", no "));
      }
      why.push(`₹${d.price}`, `ETA ~${d.etaMinutes} min`, `spice ${d.spiceLevel}/5`);
      recs.push({
        dishId: d.dishId,
        restaurantId: r.restaurantId,
        name: d.name,
        restaurantName: r.name,
        price: d.price,
        deliveryFee: r.deliveryFee,
        etaMinutes: d.etaMinutes,
        diet: d.diet,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        isJainFriendly: d.isJainFriendly,
        rating: d.rating,
        why,
      });
    }
    if (recs.length >= 5) break;
  }

  ctx.state.lastRecommendations = recs;
  ctx.state.selectedRestaurantId = recs[0]?.restaurantId;
  ctx.state.selectedDishIds = recs.map((r) => r.dishId);
  ctx.state.stage = "RECOMMENDING";
  yield { type: "card", kind: "recommendations", data: { recommendations: recs, appliedConstraints: ac } };
  yield { type: "state", stage: ctx.state.stage };

  const usedSubstitute = Boolean(missingQuery || (missingCuisines && missingCuisines.length > 0));
  if (directOrder && !usedSubstitute) {
    const top = recs[0]!;
    yield* doAddDish(ctx, top.dishId, Math.min(20, Math.max(1, qty)));
    return;
  }

  const lines = recs
    .slice(0, 3)
    .map(
      (r, i) =>
        `${i + 1}. ${r.name} at ${r.restaurantName} — ₹${r.price}, spice ${r.spiceLevel}/5, arrives in ~${r.etaMinutes} min`,
    )
    .join("\n");

  let message = "";
  if (missingQuery) {
    message = `I couldn't find "${missingQuery}" in ${ac.city} that meets all your restrictions, so here are safe alternatives instead.\n\n`;
  } else if (missingCuisines && missingCuisines.length > 0) {
    message = `I couldn't find ${missingCuisines.join(" or ")} food in ${ac.city} that meets all your restrictions, so here are safe alternatives instead.\n\n`;
  }
  message += `I found ${recs.length} safe option${recs.length === 1 ? "" : "s"} that fit your restrictions:\n${lines}\n`;

  if (qty > 1) {
    const top = recs[0]!;
    const totals = recs.map((r) => r.price * qty + r.deliveryFee);
    const minTotal = Math.min(...totals);
    const maxTotal = Math.max(...totals);
    const budget = profileBudgetRupees(ctx.profile);
    const highValueThreshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
    message += `For ${qty} portions, estimated totals are ₹${minTotal}–₹${maxTotal} depending on the dish (e.g. ${qty} × ${top.name} at ${top.restaurantName} = ₹${top.price * qty + top.deliveryFee}).`;
    if (minTotal > budget) message += ` That's above your default budget of ₹${budget}.`;
    else if (maxTotal > budget) message += ` Some of these are above your default budget of ₹${budget}.`;
    if (maxTotal > highValueThreshold) {
      message += ` Orders above ₹${highValueThreshold} need only one confirmation at checkout — I'll include the high-value acknowledgement in that single confirmation.`;
    }
    message += ` Say "${top.name}" or "add the first one" to add it to your cart, or pick another option.`;
  } else {
    message += `Tell me which one you'd like (for example, "add the first one" or the dish name), or tell me what to change.`;
  }
  yield* speak(ctx, message);
}

// ---------------------------------------------------------------------------
// Main deterministic engine
// ---------------------------------------------------------------------------

export async function* runDeterministicAgent(params: {
  userId: string;
  message: string;
  state: GenieState;
  profile: ProfileRecord;
}): AsyncGenerator<AgentEvent> {
  const ctx: Ctx = {
    userId: params.userId,
    message: params.message.trim(),
    state: params.state,
    profile: params.profile,
  };
  const { state, message } = ctx;
  state.turnCount += 1;
  const text = message;
  const raw = text.toLowerCase();

  // 1. Legacy/defensive high-value acknowledgement state: one yes places now.
  if (state.awaitingHighValueAcknowledgement) {
    if (isNegative(raw)) {
      state.awaitingHighValueAcknowledgement = false;
      state.stage = "CART_READY";
      yield* speak(ctx, "Okay, I won't place the high-value order. Your cart is saved — tell me what to change or ask me to review it again.");
      yield { type: "state", stage: state.stage };
      return;
    }
    if (isExplicitPlacementAffirmative(raw)) {
      state.highValueAcknowledged = true;
      state.awaitingHighValueAcknowledgement = false;
      state.stage = "AWAITING_CONFIRMATION";
      yield* doPlace(ctx);
      return;
    }
    yield* speak(
      ctx,
      `This order total is ₹${state.lastPreviewTotal ?? ""}, above the ₹${
        Math.round(getCommerceConfig().highValueThresholdPaise / 100)
      } high-value threshold. Say "yes" once and I'll place it — that confirms the high-value order.`,
    );
    return;
  }

  // 2. Budget override question: one yes creates the approved preview AND places it.
  if (state.pendingBudgetOverride) {
    if (isNegative(raw)) {
      state.pendingBudgetOverride = false;
      state.pendingBudgetRequiresHighValue = false;
      state.stage = "CART_READY";
      yield* speak(ctx, "No problem. Your cart is unchanged and your profile budget stays the same. What would you like to change?");
      yield { type: "state", stage: state.stage };
      return;
    }
    if (isExplicitPlacementAffirmative(raw) || /\b(proceed|anyway|override|increase)\b/.test(raw)) {
      const needsHighValueAcknowledgement = Boolean(state.pendingBudgetRequiresHighValue);
      state.pendingBudgetOverride = false;
      state.pendingBudgetRequiresHighValue = false;
      state.budgetOverrideApproved = true;
      state.highValueAcknowledged = needsHighValueAcknowledgement;
      yield* doPreview(ctx, true, {
        placeImmediately: true,
        highValueAcknowledged: needsHighValueAcknowledgement,
      });
      return;
    }
    yield* speak(ctx, 'Say "yes" and I\'ll place this order at the higher total, for this order only. Say "no" to keep your budget.');
    return;
  }

  // 3. Switch-restaurant confirmation: one yes replaces the cart, previews, and places.
  if (state.pendingSwitch) {
    if (isNegative(raw)) {
      state.pendingSwitch = undefined;
      state.stage = "CART_READY";
      yield* speak(ctx, "Okay, I kept your current cart.");
      yield { type: "state", stage: state.stage };
      return;
    }
    if (isExplicitPlacementAffirmative(raw)) {
      const sw = state.pendingSwitch;
      state.pendingSwitch = undefined;
      const added = yield* doAddDish(ctx, sw.dishId, sw.quantity, true, {
        autoPreview: false,
        quiet: true,
      });
      if (!added) return;
      yield* doPreview(ctx, Boolean(sw.budgetOverrideApproved), {
        placeImmediately: Boolean(sw.autoPlace),
        highValueAcknowledged: Boolean(sw.highValueAcknowledged),
      });
      return;
    }
    yield* speak(ctx, 'Say "yes" to replace your cart and place this order, or "no" to keep your current cart.');
    return;
  }

  // 4. Different-restaurant swap confirmation: one yes replaces the cart and places.
  if (state.pendingSwap) {
    if (isNegative(raw)) {
      state.pendingSwap = undefined;
      state.stage = "CART_READY";
      yield* speak(ctx, "Okay, I kept your current cart.");
      yield { type: "state", stage: state.stage };
      return;
    }
    if (isExplicitPlacementAffirmative(raw)) {
      const sw = state.pendingSwap;
      state.pendingSwap = undefined;
      const added = yield* doAddDish(ctx, sw.candidateDishId, sw.quantity, true, {
        autoPreview: false,
        quiet: true,
      });
      if (!added) return;
      yield* doPreview(ctx, Boolean(sw.budgetOverrideApproved), {
        placeImmediately: true,
        highValueAcknowledged: Boolean(sw.highValueAcknowledged),
      });
      return;
    }
    yield* speak(ctx, 'Say "yes" to replace your cart and place this swap, or "no" to keep your current cart.');
    return;
  }

  // 4b. Replace the cart with the user's usual order: one yes replaces and places.
  if (state.pendingUsual) {
    if (isNegative(raw)) {
      state.pendingUsual = undefined;
      state.stage = "CART_READY";
      yield* speak(ctx, "Okay, I kept your current cart.");
      yield { type: "state", stage: state.stage };
      return;
    }
    if (isExplicitPlacementAffirmative(raw)) {
      const usual = state.pendingUsual;
      state.pendingUsual = undefined;
      yield* doUsual(ctx, true, {
        placeAfterPreview: true,
        budgetOverrideApproved: Boolean(usual.budgetOverrideApproved),
        highValueAcknowledged: Boolean(usual.highValueAcknowledged),
      });
      return;
    }
    yield* speak(ctx, 'Say "yes" to replace your cart with your usual and place it, or "no" to keep your current cart.');
    return;
  }

  // 4c. Preference memory: repeat a past order ("my usual").
  if (isUsualRequest(text)) {
    yield* doUsual(ctx);
    return;
  }

  // 5. Quantity change ("make it two").
  const qtyChange = parseQuantityChange(text);
  if (qtyChange !== null) {
    yield* doQuantityChange(ctx, qtyChange);
    return;
  }

  // 6. Swap / replace.
  if (isSwapRequest(text)) {
    yield* doSwap(ctx);
    return;
  }

  // 7. Track / cancel.
  if (isTrackRequest(text)) {
    yield* doTrack(ctx);
    return;
  }
  if (isCancelRequest(text)) {
    yield* doCancel(ctx);
    return;
  }

  // 8. Explicit confirmation while a preview is active.
  if (state.stage === "AWAITING_CONFIRMATION") {
    if (isExplicitPlacementAffirmative(raw)) {
      if (state.lastPreviewRequiresHighValue) state.highValueAcknowledged = true;
      yield* doPlace(ctx);
      return;
    }
    if (isNegative(raw)) {
      const override = state.budgetOverrideApproved;
      clearPreview(state);
      state.budgetOverrideApproved = override;
      state.stage = "CART_READY";
      yield* speak(ctx, "Okay, I won't place the order. Your cart is saved — tell me what to change or say \"looks good\" to preview again.");
      yield { type: "state", stage: state.stage };
      return;
    }
    // Any other message may be a new request (e.g. "make it two") and falls through.
  }

  // 9. Explicit preview request.
  if (isPreviewRequest(text) || isApprovalOnly(text)) {
    yield* doPreview(ctx, state.budgetOverrideApproved);
    return;
  }

  // 10. View cart.
  if (isViewCartRequest(text)) {
    const res = yield* runToolStep("view_cart", {}, () => getCartView(ctx.userId), summarizeCart);
    if (!res.ok) {
      yield* speak(ctx, `I couldn't read your cart: ${res.error!.message}`);
      return;
    }
    const cart = res.data!;
    yield { type: "card", kind: "cart", data: { cart } };
    if (cart.isEmpty) {
      yield* speak(ctx, "Your cart is waiting for something good. Tell me what you're craving and I'll find something that fits.");
      return;
    }
    state.stage = "CART_READY";
    yield { type: "state", stage: state.stage };
    yield* speak(
      ctx,
      `Your cart from ${cart.restaurant?.name ?? "the restaurant"}: ${cart.items
        .map((i) => `${i.quantity} × ${i.name}`)
        .join(", ")}. Total ₹${cart.total}. Say "looks good" to review your order.`,
    );
    return;
  }

  // 11. Select a dish from the latest recommendations.
  if (state.lastRecommendations.length > 0) {
    const selection = matchRecommendation(text, state.lastRecommendations);
    if (selection.kind === "selected") {
      const quantity = state.constraints.quantity ?? state.constraints.partySize ?? 1;
      yield* doAddDish(ctx, selection.dishId, quantity);
      return;
    }
    if (selection.kind === "ambiguous") {
      state.stage = "NEEDS_CLARIFICATION";
      const list = state.lastRecommendations
        .slice(0, 5)
        .map((r, i) => `${i + 1}. ${r.name} at ${r.restaurantName}`)
        .join("; ");
      yield* speak(ctx, `Which one would you like? I found: ${list}. Say "the first one" or the dish name.`);
      yield { type: "state", stage: state.stage };
      return;
    }
    if (
      /\b(yes|add|take|choose|select|that one|this one|it)\b/.test(raw) &&
      state.lastRecommendations.length > 1 &&
      !hasOrderIntentVerb(text.replace(/\b(add|yes|please|it|that|this)\b/g, "").trim())
    ) {
      state.stage = "NEEDS_CLARIFICATION";
      const list = state.lastRecommendations
        .slice(0, 5)
        .map((r, i) => `${i + 1}. ${r.name} at ${r.restaurantName}`)
        .join("; ");
      yield* speak(ctx, `Which one would you like me to add? I found: ${list}. Say "the first one" or the dish name.`);
      yield { type: "state", stage: state.stage };
      return;
    }
  }

  // 12. New search request.
  const parsed = extractIntentConstraints(text);
  if (parsed.hasAnyConstraint || hasOrderIntentVerb(text)) {
    yield* doSearch(ctx, parsed);
    return;
  }

  // 13. Vague request -> one focused clarification question.
  state.stage = "NEEDS_CLARIFICATION";
  const suggestions = [
    "Something spicy and vegetarian under ₹300.",
    "Find Jain-friendly dinner.",
    "I want something filling, no peanuts.",
    "A dessert under ₹150.",
  ];
  const question =
    "I can help with that. What are you in the mood for? For example: \"Something spicy and vegetarian under ₹300\", \"Find Jain-friendly dinner\", or \"A dessert under ₹150\".";
  yield { type: "card", kind: "clarification", data: { question, suggestions } };
  yield* speak(ctx, question);
  yield { type: "state", stage: state.stage };
}
