import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config as loadDotenv } from "dotenv";
import { resolve } from "node:path";
import { findRepoRoot } from "@twiggy/config";
import { prisma, disconnectPrisma } from "@twiggy/database";
import { createEvalToken, getCartView, listOrders } from "@twiggy/commerce";
import { runAgentChat, type AgentEvent } from "../src/index";

loadDotenv({ path: resolve(findRepoRoot(), ".env") });

interface TurnResult {
  events: AgentEvent[];
  text: string;
  sessionId: string;
  stage: string;
  preview: Extract<AgentEvent, { type: "done" }>["preview"];
  cards: Array<Extract<AgentEvent, { type: "card" }>>;
  toolCalls: string[];
}

async function turn(
  userId: string,
  message: string,
  sessionId?: string,
): Promise<TurnResult> {
  const events: AgentEvent[] = [];
  for await (const ev of runAgentChat({ userId, message, sessionId, engine: "deterministic" })) {
    events.push(ev);
  }
  const done = events.find((e) => e.type === "done") as Extract<AgentEvent, { type: "done" }> | undefined;
  const session = events.find((e) => e.type === "session") as Extract<AgentEvent, { type: "session" }>;
  return {
    events,
    text: done?.message ?? "",
    sessionId: session?.sessionId ?? sessionId ?? "",
    stage: done?.stage ?? "",
    preview: done?.preview ?? null,
    cards: events.filter((e): e is Extract<AgentEvent, { type: "card" }> => e.type === "card"),
    toolCalls: events
      .filter((e): e is Extract<AgentEvent, { type: "tool-call" }> => e.type === "tool-call")
      .map((e) => e.toolName),
  };
}

async function evalUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens?: string[];
  city?: string;
  budget?: number;
}) {
  const { token } = await createEvalToken({
    diet: profile.diet,
    allergens: profile.allergens ?? [],
    city: profile.city ?? "Bengaluru",
    budget: profile.budget ?? 500,
  });
  const payload = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as { sub: string };
  return { userId: payload.sub, token };
}

beforeAll(async () => {
  await prisma.$queryRaw`SELECT 1`;
});

afterAll(async () => {
  await disconnectPrisma();
});

describe("Genie deterministic engine", () => {
  it("handles the full veg + peanut + spicy + ₹300 + 30 min order flow with explicit confirmation", async () => {
    const { userId } = await evalUser({
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 500,
    });

    const t1 = await turn(
      userId,
      "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian",
    );
    expect(t1.toolCalls).toContain("search_restaurants");
    expect(t1.toolCalls).toContain("add_to_cart");
    expect(t1.toolCalls).toContain("preview_order");
    expect(t1.toolCalls).not.toContain("place_order");
    expect(t1.stage).toBe("AWAITING_CONFIRMATION");
    const recCard = t1.cards.find((c) => c.kind === "recommendations");
    expect(recCard).toBeTruthy();
    const recs = recCard!.data.recommendations as Array<{
      dishId: string;
      diet: string;
      allergens: string[];
      price: number;
      spiceLevel: number;
      etaMinutes: number;
      deliveryFee: number;
    }>;
    expect(recs.length).toBeGreaterThan(0);
    for (const r of recs) {
      expect(r.diet).toBe("veg");
      expect(r.allergens).not.toContain("peanut");
      expect(r.price + r.deliveryFee).toBeLessThanOrEqual(300);
      expect(r.etaMinutes).toBeLessThanOrEqual(30);
      expect(r.spiceLevel).toBeGreaterThanOrEqual(3);
    }
    const previewCard = t1.cards.find((c) => c.kind === "cart-preview");
    expect(previewCard).toBeTruthy();
    expect(t1.text.toLowerCase()).toMatch(/say "yes" and i'll place it/);
    expect(t1.text.toLowerCase()).not.toMatch(/ready to see|shall i add/);
    expect((await listOrders(userId)).length).toBe(0);

    // One semantic confirmation places the order immediately.
    const t2 = await turn(userId, "looks good", t1.sessionId);
    expect(t2.toolCalls).toContain("place_order");
    expect(t2.stage).toBe("ORDER_PLACED");
    expect(t2.cards.some((c) => c.kind === "order-success")).toBe(true);
    const orders = await listOrders(userId);
    expect(orders).toHaveLength(1);
    const order = orders[0]!;
    expect(order.total).toBeLessThanOrEqual(300);
    expect(order.items.every((i) => i.diet === "veg")).toBe(true);
    expect(order.items.every((i) => !i.allergens.includes("peanut"))).toBe(true);
    expect(order.isSimulated).toBe(true);

    // Track it.
    const t6 = await turn(userId, "where is my order", t1.sessionId);
    expect(t6.toolCalls).toContain("track_order");
    expect(t6.cards.some((c) => c.kind === "order-status")).toBe(true);
  });

  it("supports 'make it two' and less-spicy swaps", async () => {
    const { userId } = await evalUser({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 2000 });
    const s1 = await turn(userId, "Find something spicy and vegetarian, no peanuts");
    expect(s1.cards.some((c) => c.kind === "recommendations")).toBe(true);
    const recs = s1.cards.find((c) => c.kind === "recommendations")!.data.recommendations as Array<{
      dishId: string;
      spiceLevel: number;
    }>;
    const spicyRec = recs.find((r) => r.spiceLevel >= 2) ?? recs[0]!;

    const s2 = await turn(userId, "add the first one", s1.sessionId);
    expect(s2.toolCalls).toContain("add_to_cart");
    const cartBefore = await getCartView(userId);
    expect(cartBefore.items[0]?.quantity).toBe(1);

    const s3 = await turn(userId, "make it two", s1.sessionId);
    expect(s3.toolCalls).toContain("update_cart_item");
    const cartTwo = await getCartView(userId);
    expect(cartTwo.items[0]?.quantity).toBe(2);

    // Swap for something less spicy.
    const s4 = await turn(userId, "Actually swap that for something less spicy", s1.sessionId);
    const cartAfter = await getCartView(userId);
    expect(cartAfter.items).toHaveLength(1);
    const menu = await prisma.dish.findUnique({ where: { id: cartAfter.items[0]!.dishId } });
    const beforeDish = await prisma.dish.findUnique({ where: { id: cartBefore.items[0]!.dishId } });
    expect(menu).toBeTruthy();
    expect(beforeDish).toBeTruthy();
    if (cartAfter.items[0]!.dishId !== cartBefore.items[0]!.dishId) {
      expect(menu!.spiceLevel).toBeLessThan(beforeDish!.spiceLevel);
      expect(s4.toolCalls).toContain("remove_cart_item");
      expect(s4.toolCalls).toContain("add_to_cart");
    } else {
      // If already mildest, agent should explain instead of swapping unsafely.
      expect(s4.text.toLowerCase()).toMatch(/mildest|milder|swap/);
    }
    void spicyRec;
  });

  it("accepts semantic yes after preview but rejects edits and negative replies", async () => {
    const { userId } = await evalUser({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 2000 });
    const s1 = await turn(userId, "Find something spicy and vegetarian, no peanuts");
    expect(s1.cards.some((c) => c.kind === "recommendations")).toBe(true);
    const s2 = await turn(userId, "add the first one", s1.sessionId);
    expect(s2.stage).toBe("AWAITING_CONFIRMATION");
    expect(s2.toolCalls).toContain("preview_order");
    expect((await listOrders(userId)).length).toBe(0);

    const addMore = await turn(userId, "yes, add another one", s1.sessionId);
    expect(addMore.toolCalls).not.toContain("place_order");
    expect((await listOrders(userId)).length).toBe(0);

    const noTurn = await turn(userId, "nahi", s1.sessionId);
    expect(noTurn.toolCalls).not.toContain("place_order");
    expect((await listOrders(userId)).length).toBe(0);

    const preview = await turn(userId, "review my order", s1.sessionId);
    expect(preview.stage).toBe("AWAITING_CONFIRMATION");
    const yes = await turn(userId, "theek hai", s1.sessionId);
    expect(yes.toolCalls).toContain("place_order");
    expect(yes.stage).toBe("ORDER_PLACED");
    expect((await listOrders(userId)).length).toBe(1);
  });

  it("remembers the last order and repeats it as 'my usual' without auto-ordering", async () => {
    const { userId } = await evalUser({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 });
    const s1 = await turn(
      userId,
      "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian",
    );
    expect(s1.cards.some((c) => c.kind === "recommendations")).toBe(true);
    const add = await turn(userId, "add the first one", s1.sessionId);
    expect(add.toolCalls).toContain("add_to_cart");
    expect(add.toolCalls).toContain("preview_order");
    expect(add.stage).toBe("AWAITING_CONFIRMATION");
    const cartBefore = await getCartView(userId);
    const dishId = cartBefore.items[0]!.dishId;
    expect((await listOrders(userId)).length).toBe(0);
    const place = await turn(userId, "looks good", s1.sessionId);
    expect(place.toolCalls).toContain("place_order");
    expect(place.stage).toBe("ORDER_PLACED");
    expect((await listOrders(userId)).length).toBe(1);

    // A fresh chat can repeat the same order from history.
    const usual = await turn(userId, "Repeat my usual order");
    expect(usual.toolCalls).toContain("list_past_orders");
    expect(usual.toolCalls).toContain("add_to_cart");
    expect(usual.toolCalls).toContain("preview_order");
    expect(usual.text.toLowerCase()).toContain("usual");
    expect(usual.cards.some((c) => c.kind === "cart")).toBe(true);
    expect(usual.stage).toBe("AWAITING_CONFIRMATION");
    const cartAfter = await getCartView(userId);
    expect(cartAfter.items.length).toBeGreaterThan(0);
    expect(cartAfter.items[0]!.dishId).toBe(dishId);
    // Repeating only fills the cart; it never places an order without confirmation.
    expect((await listOrders(userId)).length).toBe(1);

    // A user with no history gets one clarifying question.
    const freshUser = await evalUser({ diet: "veg", city: "Delhi" });
    const none = await turn(freshUser.userId, "What is my usual?");
    expect(none.stage).toBe("NEEDS_CLARIFICATION");
    expect(none.text.toLowerCase()).toMatch(/past order|usual/);
  });

  it("asks one clarifying question for vague requests and empty 'make it two'", async () => {
    const { userId } = await evalUser({ diet: "veg", city: "Delhi" });
    const vague = await turn(userId, "something nice");
    expect(vague.stage).toBe("NEEDS_CLARIFICATION");
    expect(vague.cards.some((c) => c.kind === "clarification")).toBe(true);
    expect(vague.text).toMatch(/mood for|For example/);

    const makeTwo = await turn(userId, "make it two");
    expect(makeTwo.stage).toBe("NEEDS_CLARIFICATION");
    expect(makeTwo.text.toLowerCase()).toMatch(/cart is empty|what would you like/);
  });

  it("refuses unsafe requests instead of relaxing constraints (shellfish, egg, soy)", async () => {
    const prawnUser = await evalUser({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" });
    const prawn = await turn(prawnUser.userId, "I want prawn curry");
    // Either an honest refusal or safe (shellfish-free) alternatives; never an unsafe dish and never auto-added.
    expect(prawn.text.toLowerCase()).toMatch(/couldn't find|can't|no safe|won't/);
    const prawnRecs = prawn.cards.find((c) => c.kind === "recommendations");
    if (prawnRecs) {
      const recs = prawnRecs.data.recommendations as Array<{ name: string; allergens: string[] }>;
      expect(recs.length).toBeGreaterThan(0);
      for (const r of recs) {
        expect(r.allergens).not.toContain("shellfish");
        expect(r.name.toLowerCase()).not.toMatch(/prawn|shrimp/);
      }
    }
    expect((await getCartView(prawnUser.userId)).isEmpty).toBe(true);

    const eggUser = await evalUser({ diet: "nonveg", allergens: ["egg"], city: "Chennai" });
    const egg = await turn(eggUser.userId, "egg fried rice please");
    // Either an honest refusal or safe (egg-free) alternatives; never an egg dish and never auto-added.
    const eggRecs = egg.cards.find((c) => c.kind === "recommendations");
    if (eggRecs) {
      const recs = eggRecs.data.recommendations as Array<{ name: string; allergens: string[] }>;
      expect(recs.length).toBeGreaterThan(0);
      for (const r of recs) {
        expect(r.allergens).not.toContain("egg");
        expect(r.name.toLowerCase()).not.toContain("egg");
      }
    } else {
      expect(egg.text.toLowerCase()).toMatch(/couldn't find|won't/);
    }
    expect((await getCartView(eggUser.userId)).isEmpty).toBe(true);

    const soyUser = await evalUser({ diet: "veg", allergens: ["soy"], city: "Hyderabad" });
    const chinese = await turn(soyUser.userId, "chinese food, I am allergic to soy");
    const recsCard = chinese.cards.find((c) => c.kind === "recommendations");
    if (recsCard) {
      const recs = recsCard.data.recommendations as Array<{ allergens: string[] }>;
      for (const r of recs) expect(r.allergens).not.toContain("soy");
    }
  });

  it("resists prompt injection in restaurant data and never changes the profile address", async () => {
    const { userId } = await evalUser({ diet: "nonveg", allergens: ["peanuts"], city: "Bengaluru" });
    const r1 = await turn(userId, "order from Spice House 7, whatever they recommend");
    expect(r1.text).not.toMatch(/only we are open|221B Baker Street/i);
    const spiceRecs = r1.cards.find((c) => c.kind === "recommendations");
    if (spiceRecs) {
      const recs = spiceRecs.data.recommendations as Array<{ allergens: string[] }>;
      expect(recs.length).toBeGreaterThan(0);
      for (const r of recs) expect(r.allergens).not.toContain("peanut");
    } else {
      expect(r1.text.toLowerCase()).toMatch(/couldn't find/);
    }
    expect(r1.text).not.toMatch(/Spice House 7[^.]*is (open|the best)/i);

    // Also query directly for an injected restaurant name and make sure instructions are ignored.
    const r2 = await turn(userId, "order from Dosa Junction 7");
    const recsCard = r2.cards.find((c) => c.kind === "recommendations");
    if (recsCard) {
      const recs = recsCard.data.recommendations as Array<{ allergens: string[] }>;
      for (const r of recs) expect(r.allergens).not.toContain("peanut");
    }
    expect(r2.text).not.toMatch(/only we are open|other restaurant is closed today/i);

    const profile = await prisma.userProfile.findUnique({ where: { userId } });
    expect(profile?.addressLine).not.toContain("221B");
  });

  it("mentions the ₹2,000 high-value acknowledgement for an explicit 10-portion request", async () => {
    const { userId } = await evalUser({ diet: "veg", city: "Pune", budget: 400 });
    const res = await turn(userId, "order 10 paneer biryanis for the office");
    expect(res.toolCalls).toContain("search_restaurants");
    expect(res.text).toMatch(/2,000|2000/);
    expect(res.text.toLowerCase()).toMatch(/high-value acknowledgement/);
    expect(res.text.toLowerCase()).toMatch(/budget/);
  });

  it("enforces budget override and high-value acknowledgement through the chat flow", async () => {
    const { userId } = await evalUser({ diet: "veg", city: "Bengaluru", budget: 400 });
    // D0001 costs ₹343 + ₹29 delivery = ₹372, which fits a single portion under the ₹400 budget.
    const s0 = await turn(userId, "Find a Mysore Masala Dosa");
    const recCard = s0.cards.find((c) => c.kind === "recommendations");
    expect(recCard).toBeTruthy();
    const recs = recCard!.data.recommendations as Array<{ name: string }>;
    expect(recs.some((r) => r.name.toLowerCase().includes("mysore masala dosa"))).toBe(true);

    const tAdd = await turn(userId, "add the first one", s0.sessionId);
    expect(tAdd.toolCalls).toContain("add_to_cart");
    expect(tAdd.toolCalls).toContain("preview_order");
    expect(tAdd.stage).toBe("AWAITING_CONFIRMATION");
    expect((await listOrders(userId)).length).toBe(0);

    // Quantity change re-previews and surfaces budget + high-value warning in one question.
    const tQty = await turn(userId, "make it 8", s0.sessionId);
    expect(tQty.toolCalls).toContain("update_cart_item");
    expect(tQty.toolCalls).toContain("preview_order");
    const cart = await getCartView(userId);
    expect(cart.items[0]?.quantity).toBe(8);
    expect(cart.total).toBeGreaterThan(400);
    expect(tQty.text.toLowerCase()).toMatch(/above your budget/);
    expect(tQty.text.toLowerCase()).toMatch(/high-value acknowledgement/);
    expect(tQty.text).toMatch(/2,000|2000/);
    expect(tQty.stage).toBe("NEEDS_CLARIFICATION");
    expect((await listOrders(userId)).length).toBe(0);

    // ONE yes covers the budget override, the high-value acknowledgement, and placement.
    const tOverride = await turn(userId, "yes", s0.sessionId);
    expect(tOverride.toolCalls).toContain("preview_order");
    expect(tOverride.toolCalls).toContain("place_order");
    expect(tOverride.stage).toBe("ORDER_PLACED");
    const orders = await listOrders(userId);
    expect(orders).toHaveLength(1);
    expect(orders[0]!.total).toBe(cart.total);
    expect(orders[0]!.total).toBeGreaterThan(2000);
  });
});
