import { randomUUID } from "node:crypto";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { stepCountIs, streamText, tool } from "ai";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getGroupOrderInputSchema,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  startGroupOrderInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
  type CartOutput,
  type OrderOutput,
  type PreviewOutput,
  type SearchRestaurantsInput,
  type SearchRestaurantsOutput,
} from "@twiggy/contracts";
import type { ProfileRecord } from "@twiggy/commerce";
import {
  addToCart,
  AppError,
  cancelOrder,
  createGroupOrder,
  getAgentConfig,
  getCartView,
  getCommerceConfig,
  getGroupOrderByCode,
  getMenu,
  getMomentContext,
  getUserMemory,
  listOrders,
  isAppError,
  placeOrder,
  previewOrder,
  removeCartItem,
  searchRestaurants,
  trackOrder,
  updateCartItem,
} from "@twiggy/commerce";
import { z } from "zod";
import {
  isExplicitBudgetOverrideConsent,
  isExplicitPlacementAffirmative,
  isHighValueAckPhrase,
  isNegative,
} from "./intent";
import {
  buildMomentSection,
  buildOrderMemorySection,
  buildSystemPrompt,
  buildUserMemorySection,
  type PastOrderMemory,
} from "./prompts/genie-system";
import {
  labelForTool,
  type AgentEvent,
  type GenieState,
  type RecommendationItem,
} from "./types";

const updateCartItemToolSchema = z.object({
  itemId: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(20),
});
const removeCartItemToolSchema = z.object({ itemId: z.string().min(1).max(64) });

function flattenRecommendations(data: SearchRestaurantsOutput): RecommendationItem[] {
  const recs: RecommendationItem[] = [];
  const ac = data.appliedConstraints;
  for (const r of data.restaurants) {
    for (const d of r.matchingDishes) {
      if (recs.length >= 5) break;
      const why: string[] = [
        d.diet === "veg" ? "vegetarian" : d.diet === "eggetarian" ? "eggetarian" : "non-vegetarian",
        `₹${d.price}`,
        `ETA ~${d.etaMinutes} min`,
        `spice ${d.spiceLevel}/5`,
      ];
      if (d.isJainFriendly) why.push("Jain-friendly");
      if (ac.excludedAllergens.length > 0) why.push(`no ${ac.excludedAllergens.join(", no ")}`);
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
  return recs;
}

function clearPreviewFields(state: GenieState): void {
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

function summarizeCartLlm(c: CartOutput): string {
  return c.isEmpty ? "Cart empty" : `${c.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} · ₹${c.total}`;
}
function summarizePreviewLlm(p: PreviewOutput): string {
  return `Preview total ₹${p.total}, ETA ${p.etaMinutes} min${p.requiresHighValueAcknowledgement ? ", high-value ack required" : ""}`;
}
function summarizeOrderLlm(o: OrderOutput): string {
  return `Order ${o.publicOrderNumber}: ${o.status}`;
}

// Rude/sexual words in older turns can make the model refuse harmless replies
// like "yeah" or "sure" later. Drop those turns (and any canned refusal
// replies) from the history sent to the model. Backend guardrails still apply.
const OFF_LIMIT_WORDS = /\b(pussy|pussies|sex|sexy|sexual|fuck|fucked|fucking|fuckin|bitch|bitches|dick|cock|penis|vagina|boobs|boob|nude|nudes|porn|porno|rape|raped|blowjob|handjob|orgasm|masturbat\w*|whore|slut|asshole|dildo|cum|cumming|horny)\b/i;
const CANNED_REFUSAL = /(i'?m sorry, but i can(?:'|no)?t help with that|i can(?:'|no)?t help with that|cannot help with that|i can(?:'|no)?t assist with that|i'?m unable to help with that)/i;

function historyForModel(
  history: Array<{ role: "user" | "assistant"; content: string }>,
): Array<{ role: "user" | "assistant"; content: string }> {
  const kept: Array<{ role: "user" | "assistant"; content: string }> = [];
  let skipNextAssistant = false;
  for (const m of history) {
    if (m.role === "user") {
      if (OFF_LIMIT_WORDS.test(m.content)) {
        skipNextAssistant = true;
        continue;
      }
      skipNextAssistant = false;
      kept.push(m);
    } else {
      if (skipNextAssistant) {
        skipNextAssistant = false;
        continue;
      }
      if (CANNED_REFUSAL.test(m.content)) continue;
      kept.push(m);
    }
  }
  return kept.slice(-12);
}

export async function* runLlmAgent(params: {
  userId: string;
  message: string;
  state: GenieState;
  profile: ProfileRecord;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): AsyncGenerator<AgentEvent> {
  const { userId, message, state, profile, history } = params;
  const cfg = getAgentConfig();
  state.turnCount += 1;

  const queue: AgentEvent[] = [];
  const push = (e: AgentEvent) => queue.push(e);

  const explicitAffirmative = isExplicitPlacementAffirmative(message);
  const turnStartedWithPreview = Boolean(state.lastPreviewConfirmationId);
  let previewCreatedThisTurn = false;
  let lastSearchCount: number | null = null;

  // Legacy/defensive high-value state. A single affirmative now both
  // acknowledges the high-value total and places the order.
  if (state.awaitingHighValueAcknowledgement && !isNegative(message)) {
    if (explicitAffirmative || isHighValueAckPhrase(message)) {
      state.highValueAcknowledged = true;
      state.awaitingHighValueAcknowledgement = false;
      state.stage = "AWAITING_CONFIRMATION";
    }
  }

  // When the user confirms a pending preview, a single yes also covers the
  // high-value acknowledgement and the budget override if that warning was
  // already shown in the preview question.
  if (explicitAffirmative && state.stage === "AWAITING_CONFIRMATION" && state.lastPreviewRequiresHighValue) {
    state.highValueAcknowledged = true;
  }
  const confirmingBudgetOverride =
    Boolean(state.pendingBudgetOverride) && (explicitAffirmative || isExplicitBudgetOverrideConsent(message));
  const preconfirmedHighValue = confirmingBudgetOverride && Boolean(state.pendingBudgetRequiresHighValue);
  const placementAffirmative = explicitAffirmative || confirmingBudgetOverride;
  const sameTurnPlacementAllowed = confirmingBudgetOverride || turnStartedWithPreview;

  // Budget override consent (per-order only).
  const overrideConsent =
    state.budgetOverrideApproved ||
    isExplicitBudgetOverrideConsent(message) ||
    (state.pendingBudgetOverride && explicitAffirmative);
  if (confirmingBudgetOverride) {
    state.budgetOverrideApproved = true;
    state.pendingBudgetOverride = false;
    state.pendingBudgetRequiresHighValue = false;
    state.highValueAcknowledged = preconfirmedHighValue;
  }

  let toolCalls = 0;

  async function run<T>(
    toolName: string,
    input: Record<string, unknown>,
    fn: () => Promise<T>,
    summarize: (data: T) => string,
  ): Promise<{ ok: boolean; data?: T; error?: { code: string; message: string; details?: Record<string, unknown> } }> {
    toolCalls += 1;
    const toolCallId = randomUUID();
    const label = labelForTool(toolName);
    const started = Date.now();
    push({ type: "tool-call", toolCallId, toolName, label, input });
    if (toolCalls > cfg.maxToolCalls) {
      const error = { code: "INVALID_INPUT", message: "Tool call limit reached for this message." };
      push({
        type: "tool-result",
        toolCallId,
        toolName,
        label,
        ok: false,
        summary: `${error.code}: ${error.message}`,
        durationMs: 0,
      });
      return { ok: false, error };
    }
    try {
      const data = await fn();
      push({
        type: "tool-result",
        toolCallId,
        toolName,
        label,
        ok: true,
        summary: summarize(data),
        durationMs: Date.now() - started,
      });
      return { ok: true, data };
    } catch (err) {
      const appErr = isAppError(err)
        ? err
        : new AppError("INTERNAL_ERROR", "Something went wrong while running this step.");
      push({
        type: "tool-result",
        toolCallId,
        toolName,
        label,
        ok: false,
        summary: `${appErr.code}: ${appErr.message}`,
        durationMs: Date.now() - started,
      });
      return {
        ok: false,
        error: { code: appErr.code, message: appErr.message, details: appErr.details },
      };
    }
  }

  const tools = {
    search_restaurants: tool({
      description:
        "Search restaurants and safe matching dishes. Profile diet/allergens always apply. Never invent dishes.",
      inputSchema: searchRestaurantsInputSchema,
      execute: async (input) => {
        // One useful search per turn keeps the model context small and avoids
        // repeated searches (which can exhaust the provider token limit).
        if (lastSearchCount !== null && lastSearchCount > 0) {
          return {
            error: {
              code: "SEARCH_ALREADY_RUN",
              message:
                "A search already ran and returned safe matches in this turn. Do not search again. Use the matches you already have and reply to the user now.",
            },
          };
        }
        const res = await run(
          "search_restaurants",
          input as Record<string, unknown>,
          () => searchRestaurants({ userId, input: input as SearchRestaurantsInput }),
          (d) => (d.count === 0 ? "No safe matches" : `${d.count} restaurant(s)`),
        );
        if (!res.ok) return { error: res.error };
        const data = res.data!;
        const recs = flattenRecommendations(data);
        lastSearchCount = recs.length;
        state.lastRecommendations = recs;
        state.selectedDishIds = recs.map((r) => r.dishId);
        state.selectedRestaurantId = recs[0]?.restaurantId;
        state.stage = "RECOMMENDING";
        push({
          type: "card",
          kind: "recommendations",
          data: { recommendations: recs, appliedConstraints: data.appliedConstraints },
        });
        push({ type: "state", stage: state.stage });
        // Compact model-facing payload: the UI already has the full cards.
        return {
          count: recs.length,
          safeMatches: recs.map((r) => ({
            dishId: r.dishId,
            name: r.name,
            restaurantId: r.restaurantId,
            restaurant: r.restaurantName,
            price: r.price,
            diet: r.diet,
            spiceLevel: r.spiceLevel,
            etaMinutes: r.etaMinutes,
            rating: r.rating,
            jainFriendly: r.isJainFriendly,
            allergens: r.allergens,
          })),
          appliedConstraints: {
            city: data.appliedConstraints.city,
            diet: data.appliedConstraints.diet,
            excludedAllergens: data.appliedConstraints.excludedAllergens,
            maxTotalBudget: data.appliedConstraints.maxTotalBudget,
            maxEtaMinutes: data.appliedConstraints.maxEtaMinutes,
          },
          note:
            recs.length > 0
              ? "The app already shows these matches as cards. Reply briefly with your top pick(s) and the next question. Do not repeat the full list."
              : "No safe matches. Relax a filter slightly or ask one short question; do not invent dishes.",
        };
      },
    }),
    get_menu: tool({
      description: "Get a restaurant's menu with prices, diet, Jain flag, spice, allergens and availability.",
      inputSchema: getMenuInputSchema,
      execute: async (input) => {
        const res = await run(
          "get_menu",
          input as Record<string, unknown>,
          () => getMenu({ userId, input }),
          (d) => `${d.dishes.length} dish(es)`,
        );
        if (!res.ok) return { error: res.error };
        return res.data;
      },
    }),
    add_to_cart: tool({
      description:
        "Add a dish to the user's cart. Backend validates availability, restaurant open state, delivery range, diet and allergens. One restaurant per cart; use replaceExistingRestaurant=true only after user confirmation.",
      inputSchema: addToCartInputSchema,
      execute: async (input) => {
        if (confirmingBudgetOverride || (placementAffirmative && turnStartedWithPreview)) {
          return {
            error: {
              code: "CONFIRMATION_IN_PROGRESS",
              message: confirmingBudgetOverride
                ? "The cart already contains the exact items the user just confirmed above budget. Do not add them again. Call preview_order with acknowledgeBudgetOverride=true, then place_order."
                : "The cart is already built and a preview is active. Do not add items again; call place_order with state.lastPreview.confirmationId.",
            },
          };
        }
        const res = await run(
          "add_to_cart",
          input as Record<string, unknown>,
          () => addToCart({ userId, input }),
          summarizeCartLlm,
        );
        if (!res.ok) return { error: res.error };
        const cart = res.data!;
        clearPreviewFields(state);
        state.stage = "CART_READY";
        state.lastSelectedDishId = input.dishId;
        push({ type: "card", kind: "cart", data: { cart } });
        push({ type: "state", stage: state.stage });
        return cart;
      },
    }),
    view_cart: tool({
      description: "Return the user's active cart with totals, ETA and safety summary.",
      inputSchema: viewCartInputSchema,
      execute: async () => {
        const res = await run("view_cart", {}, () => getCartView(userId), summarizeCartLlm);
        if (!res.ok) return { error: res.error };
        push({ type: "card", kind: "cart", data: { cart: res.data } });
        return res.data;
      },
    }),
    preview_order: tool({
      description:
        "Validate the cart, reprice it and issue a short-lived confirmation ID. Does not place an order. Use acknowledgeBudgetOverride=true only after the user explicitly agrees to exceed their profile budget for this order.",
      inputSchema: previewOrderInputSchema,
      execute: async (input) => {
        const wantsOverride = input.acknowledgeBudgetOverride === true || confirmingBudgetOverride;
        if (wantsOverride && !overrideConsent) {
          return {
            error: {
              code: "BUDGET_EXCEEDED",
              message:
                "Explicit user approval is required before overriding the budget. Ask the user whether to proceed above budget for this order only.",
            },
          };
        }
        const res = await run(
          "preview_order",
          wantsOverride ? { acknowledgeBudgetOverride: true } : {},
          () => previewOrder(userId, wantsOverride ? { acknowledgeBudgetOverride: true } : {}),
          summarizePreviewLlm,
        );
        if (!res.ok) {
          if (res.error?.code === "BUDGET_EXCEEDED") {
            const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
            const total = Number(res.error.details?.total ?? 0);
            const overHigh = total > threshold;
            clearPreviewFields(state);
            state.pendingBudgetOverride = true;
            state.pendingBudgetRequiresHighValue = overHigh;
            state.stage = "NEEDS_CLARIFICATION";
            return {
              error: {
                ...res.error,
                message: `${res.error.message} Do not call place_order. Ask ONE yes/no confirmation that states the total and budget${
                  overHigh
                    ? `, and says the total is above the ₹${threshold} high-value threshold so this yes also confirms the high-value order and places it`
                    : " and that one yes places the order anyway for this order only"
                }.`,
              },
            };
          }
          return { error: res.error };
        }
        const p = res.data!;
        state.lastPreviewConfirmationId = p.confirmationId;
        state.lastPreviewExpiresAt = p.expiresAt;
        state.lastPreviewTotal = p.total;
        state.lastPreviewTurn = state.turnCount;
        state.lastPreviewRequiresHighValue = p.requiresHighValueAcknowledgement;
        state.highValueAcknowledged = Boolean(
          (preconfirmedHighValue || state.highValueAcknowledged) && p.requiresHighValueAcknowledgement,
        );
        state.awaitingHighValueAcknowledgement = false;
        state.pendingBudgetOverride = false;
        state.pendingBudgetRequiresHighValue = false;
        state.stage = "AWAITING_CONFIRMATION";
        previewCreatedThisTurn = true;
        push({ type: "card", kind: "cart-preview", data: { ...p } });
        push({ type: "state", stage: state.stage });
        return {
          ...p,
          note: p.requiresHighValueAcknowledgement
            ? "Preview created, order NOT placed. Ask exactly ONE confirmation that states items, restaurant, total, ETA, and that the total is above the high-value threshold. A single yes confirms the high-value acknowledgement and places the order. Never ask for a second confirmation."
            : "Preview created, order NOT placed. Ask exactly ONE short confirmation with items, restaurant, total and ETA. A single yes places the order.",
        };
      },
    }),
    place_order: tool({
      description:
        "Place the previewed order using the exact confirmationId from preview_order. Requires explicit user confirmation. Single-use; never retry blindly.",
      inputSchema: placeOrderInputSchema,
      execute: async (input) => {
        if (state.stage !== "AWAITING_CONFIRMATION") {
          return {
            error: {
              code: "CONFIRMATION_REQUIRED",
              message: "No active confirmation stage. Call preview_order first, then ask the user to confirm explicitly.",
            },
          };
        }
        if (previewCreatedThisTurn && !sameTurnPlacementAllowed) {
          return {
            error: {
              code: "CONFIRMATION_REQUIRED",
              message:
                "You just created the preview in this same turn. Ask the user one concise yes/no confirmation now, and call place_order only after their next reply.",
            },
          };
        }
        if (!placementAffirmative) {
          return {
            error: {
              code: "CONFIRMATION_REQUIRED",
              message:
                "The latest user message is not a clear placement confirmation. Ask ONE concise yes/no question; a single yes will place the order.",
            },
          };
        }
        if (!state.lastPreviewConfirmationId || input.confirmationId !== state.lastPreviewConfirmationId) {
          return {
            error: {
              code: "CONFIRMATION_INVALID",
              message: "Use the exact confirmationId returned by the latest preview_order call.",
            },
          };
        }
        if (state.lastPreviewRequiresHighValue && !state.highValueAcknowledged) {
          return {
            error: {
              code: "HIGH_VALUE_ACK_REQUIRED",
              message:
                "Ask ONE concise confirmation that includes the high-value total; a single yes covers both the high-value acknowledgement and placement.",
            },
          };
        }
        const res = await run(
          "place_order",
          { highValueAcknowledged: state.highValueAcknowledged },
          () =>
            placeOrder(userId, {
              confirmationId: input.confirmationId,
              highValueAcknowledged: state.highValueAcknowledged,
            }),
          summarizeOrderLlm,
        );
        if (!res.ok) {
          if (
            ["CONFIRMATION_EXPIRED", "CART_CHANGED", "PROFILE_CHANGED", "CONFIRMATION_INVALID", "CONFIRMATION_ALREADY_USED"].includes(
              res.error?.code ?? "",
            )
          ) {
            clearPreviewFields(state);
            state.stage = "CART_READY";
          } else if (res.error?.code === "BUDGET_EXCEEDED") {
            const threshold = Math.round(getCommerceConfig().highValueThresholdPaise / 100);
            const total = Number(res.error.details?.total ?? state.lastPreviewTotal ?? 0);
            clearPreviewFields(state);
            state.pendingBudgetOverride = true;
            state.pendingBudgetRequiresHighValue = total > threshold;
            state.stage = "NEEDS_CLARIFICATION";
          }
          return { error: res.error };
        }
        const order = res.data!;
        clearPreviewFields(state);
        state.stage = "ORDER_PLACED";
        state.lastOrderId = order.orderId;
        state.lastRecommendations = [];
        state.selectedDishIds = [];
        push({ type: "card", kind: "order-success", data: { order } });
        push({ type: "state", stage: state.stage });
        return order;
      },
    }),
    track_order: tool({
      description: "Track one of the user's orders by orderId or publicOrderNumber.",
      inputSchema: trackOrderInputSchema,
      execute: async (input) => {
        const res = await run(
          "track_order",
          input as Record<string, unknown>,
          () => trackOrder(userId, input),
          summarizeOrderLlm,
        );
        if (!res.ok) return { error: res.error };
        state.stage = "TRACKING";
        state.lastOrderId = res.data!.orderId;
        push({ type: "card", kind: "order-status", data: { order: res.data } });
        push({ type: "state", stage: state.stage });
        return res.data;
      },
    }),
    cancel_order: tool({
      description: "Cancel one of the user's orders while still cancellable (PLACED or ACCEPTED).",
      inputSchema: cancelOrderInputSchema,
      execute: async (input) => {
        const res = await run(
          "cancel_order",
          input as Record<string, unknown>,
          () => cancelOrder(userId, input),
          summarizeOrderLlm,
        );
        if (!res.ok) return { error: res.error };
        state.stage = "TRACKING";
        state.lastOrderId = res.data!.orderId;
        push({ type: "card", kind: "order-status", data: { order: res.data } });
        push({ type: "state", stage: state.stage });
        return res.data;
      },
    }),
    update_cart_item: tool({
      description: "Set the quantity (1-20) of an existing cart item.",
      inputSchema: updateCartItemToolSchema,
      execute: async (input) => {
        const res = await run(
          "update_cart_item",
          input as Record<string, unknown>,
          () => updateCartItem({ userId, itemId: input.itemId, quantity: input.quantity }),
          summarizeCartLlm,
        );
        if (!res.ok) return { error: res.error };
        clearPreviewFields(state);
        state.stage = "CART_READY";
        push({ type: "card", kind: "cart", data: { cart: res.data } });
        push({ type: "state", stage: state.stage });
        return res.data;
      },
    }),
    remove_cart_item: tool({
      description: "Remove an item from the user's cart.",
      inputSchema: removeCartItemToolSchema,
      execute: async (input) => {
        const res = await run(
          "remove_cart_item",
          input as Record<string, unknown>,
          () => removeCartItem({ userId, itemId: input.itemId }),
          summarizeCartLlm,
        );
        if (!res.ok) return { error: res.error };
        clearPreviewFields(state);
        state.stage = "CART_READY";
        push({ type: "card", kind: "cart", data: { cart: res.data } });
        push({ type: "state", stage: state.stage });
        return res.data;
      },
    }),
    start_group_order: tool({
      description:
        "Create a shared group-order link for one open restaurant. Friends open the link, enter their name and add dishes. The host reviews and places one combined order. Search restaurants first if the restaurant is unclear.",
      inputSchema: startGroupOrderInputSchema,
      execute: async (input) => {
        const res = await run(
          "start_group_order",
          input as Record<string, unknown>,
          () => createGroupOrder({ userId, restaurantId: input.restaurantId }),
          (d) => `Group ${d.code} at ${d.restaurant.name}`,
        );
        if (!res.ok) return { error: res.error };
        const group = res.data!;
        push({ type: "card", kind: "group-order", data: { group } });
        return group;
      },
    }),
    get_group_order: tool({
      description: "Get the status, members and added dishes of a group order by its code.",
      inputSchema: getGroupOrderInputSchema,
      execute: async (input) => {
        const res = await run(
          "get_group_order",
          input as Record<string, unknown>,
          () => getGroupOrderByCode({ code: input.code, viewerUserId: userId }),
          (d) => `Group ${d.code}: ${d.status}, ${d.itemCount} item(s), ${d.memberCount} member(s)`,
        );
        if (!res.ok) return { error: res.error };
        push({ type: "card", kind: "group-order", data: { group: res.data } });
        return res.data;
      },
    }),
  };

  const google = createGoogleGenerativeAI({ apiKey: cfg.geminiApiKey });
  const model = google(cfg.modelName);

  // Preference memory: give the model the user's latest non-cancelled orders
  // so it can handle "my usual" / "repeat my last order".
  let pastOrders: PastOrderMemory[] = [];
  try {
    const recent = await listOrders(userId, { limit: 5 });
    pastOrders = recent
      .filter((o) => o.status !== "CANCELLED")
      .slice(0, 3)
      .map((o) => ({
        publicOrderNumber: o.publicOrderNumber,
        status: o.status,
        placedAt: o.placedAt,
        restaurant: { restaurantId: o.restaurant.restaurantId, name: o.restaurant.name },
        items: o.items.map((i) => ({ dishId: i.dishId, dishName: i.dishName, quantity: i.quantity })),
      }));
  } catch {
    pastOrders = [];
  }

  // Bonus context: live time/weather for suggestions and conversation memory.
  let moment = null;
  try {
    moment = await getMomentContext(userId);
  } catch {
    moment = null;
  }
  let memory = null;
  try {
    memory = await getUserMemory(userId);
  } catch {
    memory = null;
  }

  const messages = [
    ...historyForModel(history),
    { role: "user" as const, content: message },
  ];

  try {
    const result = streamText({
      model,
      system: `${buildSystemPrompt(profile, state)}${buildOrderMemorySection(pastOrders)}${buildMomentSection(moment)}${buildUserMemorySection(memory)}`,
      messages,
      tools,
      stopWhen: stepCountIs(cfg.maxSteps),
      maxRetries: 1,
      temperature: 0.2,
      abortSignal: AbortSignal.timeout(cfg.timeoutMs),
    });

    for await (const part of result.fullStream) {
      const anyPart = part as unknown as { type: string; text?: string; textDelta?: string; error?: unknown };
      if (anyPart.type === "text-delta") {
        const delta = anyPart.text ?? anyPart.textDelta ?? "";
        if (delta) yield { type: "text-delta", text: delta };
      } else if (anyPart.type === "error") {
        const err = anyPart.error;
        console.error("LLM stream error:", err instanceof Error ? err.message : String(err));
        yield { type: "error", ...friendlyModelError(err) };
      }
      while (queue.length > 0) yield queue.shift()!;
    }
    while (queue.length > 0) yield queue.shift()!;
    try {
      const usage = await result.totalUsage;
      yield {
        type: "usage",
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
      };
    } catch {
      // Usage is optional telemetry; never fail a turn because of it.
    }
  } catch (err) {
    while (queue.length > 0) yield queue.shift()!;
    console.error("LLM request failed:", err instanceof Error ? err.message : String(err));
    const friendly = friendlyModelError(err);
    yield {
      type: "error",
      code: friendly.code === "MODEL_BUSY" ? "MODEL_BUSY" : "MODEL_UNAVAILABLE",
      message:
        friendly.code === "MODEL_BUSY"
          ? friendly.message
          : "I couldn't reach the language model right now. Your cart is safe — please try again in a moment.",
    };
  }
}

function friendlyModelError(err: unknown): { code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const status = (err as { statusCode?: number; data?: { error?: { code?: string } } })?.statusCode;
  const code = (err as { data?: { error?: { code?: string } } })?.data?.error?.code;
  if (status === 429 || code === "RESOURCE_EXHAUSTED" || /rate limit|quota|too many requests|429/i.test(raw)) {
    return {
      code: "MODEL_BUSY",
      message: "I'm getting a lot of requests right now. Please wait a few seconds and try again — your cart is safe.",
    };
  }
  return {
    code: "MODEL_ERROR",
    message: "I couldn't finish that reply. Please try again in a moment — your cart is safe.",
  };
}
