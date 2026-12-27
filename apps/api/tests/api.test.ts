import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { prisma, disconnectPrisma } from "@twiggy/database";
import { runSimulatorTick } from "@twiggy/commerce";
import { apiJson, createTestApp, getEvalToken } from "./helpers";

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await disconnectPrisma();
});

describe("health", () => {
  it("is public and reports database status", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.status).toBe("ok");
    expect(res.json().data.database).toBe("up");
  });
});

describe("evaluation token contract", () => {
  it("returns only { token } and creates a fresh user with the exact profile each time", async () => {
    const res1 = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 },
    });
    expect(res1.statusCode).toBe(200);
    const body1 = res1.json();
    expect(Object.keys(body1)).toEqual(["token"]);
    expect(typeof body1.token).toBe("string");

    const res2 = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 },
    });
    expect(res2.statusCode).toBe(200);
    const token2 = res2.json().token as string;
    expect(token2).not.toBe(body1.token);

    const me1 = await apiJson<{ data: { user: { id: string }; profile: Record<string, unknown> } }>(
      app,
      body1.token,
      "GET",
      "/api/auth/me",
    );
    const me2 = await apiJson<{ data: { user: { id: string }; profile: Record<string, unknown> } }>(
      app,
      token2,
      "GET",
      "/api/auth/me",
    );
    expect(me1.statusCode).toBe(200);
    expect(me2.statusCode).toBe(200);
    expect(me1.body.data.user.id).not.toBe(me2.body.data.user.id);
    expect(me1.body.data.profile.diet).toBe("veg");
    expect(me1.body.data.profile.allergens).toEqual(["peanuts"]);
    expect(me1.body.data.profile.city).toBe("Bengaluru");
    expect(me1.body.data.profile.budget).toBe(500);
    expect(me1.body.data.profile.address).toContain("simulated");
  });

  it("rejects unsupported diet values and invalid budgets", async () => {
    const badDiet = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "keto", allergens: [], city: "Bengaluru", budget: 500 },
    });
    expect(badDiet.statusCode).toBe(400);
    expect(badDiet.json().error.code).toBe("INVALID_INPUT");

    const badBudget = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", allergens: [], city: "Bengaluru", budget: -5 },
    });
    expect(badBudget.statusCode).toBe(400);
  });

  it("token works on authenticated commerce routes and missing auth fails", async () => {
    const token = await getEvalToken(app, { diet: "veg" });
    const okRes = await apiJson(app, token, "GET", "/api/profile");
    expect(okRes.statusCode).toBe(200);
    const noAuth = await app.inject({ method: "GET", url: "/api/profile" });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json().error.code).toBe("UNAUTHENTICATED");
    const badAuth = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: "Bearer not.a.jwt" },
    });
    expect(badAuth.statusCode).toBe(401);
  });
});

describe("signup, login, profile", () => {
  it("supports signup, session cookie, login, logout and profile updates", async () => {
    const email = `user-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    const signup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      payload: {
        name: "Aarav",
        email,
        password: "a-long-password-123",
        city: "Bengaluru",
        address: "Indiranagar, Bengaluru",
        diet: "veg",
        allergens: ["peanuts"],
        budget: 500,
      },
    });
    expect(signup.statusCode, signup.body).toBe(200);
    const cookie = signup.headers["set-cookie"];
    expect(String(cookie)).toContain("twiggy_session=");
    expect(String(cookie)).toContain("HttpOnly");
    expect(signup.json().data.token).toBeTruthy();

    // cookie-based session works
    const cookieValue = String(cookie).split(";")[0]!;
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: cookieValue } });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.user.email).toBe(email);

    const dup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      payload: { name: "Aarav", email, password: "a-long-password-123" },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("EMAIL_TAKEN");

    const badLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email, password: "wrong-password" },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(badLogin.json().error.code).toBe("INVALID_CREDENTIALS");

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email, password: "a-long-password-123" },
    });
    expect(login.statusCode).toBe(200);
    const token = login.json().data.token as string;

    const patch = await apiJson<{ data: Record<string, unknown> }>(
      app,
      token,
      "PATCH",
      "/api/profile",
      { diet: "jain", allergens: ["dairy"], budget: 350, city: "Pune", address: "Koregaon Park, Pune" },
    );
    expect(patch.statusCode, JSON.stringify(patch.body)).toBe(200);
    const profile = await apiJson<{ data: Record<string, unknown> }>(app, token, "GET", "/api/profile");
    expect(profile.body.data.diet).toBe("jain");
    expect(profile.body.data.allergens).toEqual(["dairy"]);
    expect(profile.body.data.budget).toBe(350);
    expect(profile.body.data.city).toBe("Pune");

    const logout = await app.inject({ method: "POST", url: "/api/auth/logout" });
    expect(logout.statusCode).toBe(200);
  });
});

describe("search safety and filtering", () => {
  it("applies diet and allergen restrictions to dishes, not just labels", async () => {
    const token = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru" });
    const res = await apiJson<{
      data: {
        restaurants: Array<{
          restaurantId: string;
          city: string;
          matchingDishes: Array<{ dishId: string; diet: string; allergens: string[]; price: number; etaMinutes: number }>;
        }>;
        count: number;
        appliedConstraints: { excludedAllergens: string[]; diet: string };
      };
    }>(app, token, "POST", "/api/commerce/search", { limit: 20 });

    expect(res.statusCode).toBe(200);
    const data = res.body.data;
    expect(data.count).toBeGreaterThan(0);
    expect(data.appliedConstraints.diet).toBe("veg");
    expect(data.appliedConstraints.excludedAllergens).toContain("peanut");
    for (const r of data.restaurants) {
      expect(r.city).toBe("Bengaluru");
      expect(r.matchingDishes.length).toBeGreaterThan(0);
      for (const d of r.matchingDishes) {
        expect(["veg"]).toContain(d.diet);
        expect(d.allergens).not.toContain("peanut");
      }
    }
  });

  it("never returns closed restaurants by default and returns them marked unavailable when openNow=false", async () => {
    const token = await getEvalToken(app, { diet: "nonveg", city: "Bengaluru", budget: 1000 });
    const open = await apiJson<{ data: { restaurants: Array<{ restaurantId: string; isOpen: boolean }> } }>(
      app,
      token,
      "POST",
      "/api/commerce/search",
      { limit: 20, openNow: true },
    );
    expect(open.body.data.restaurants.every((r) => r.isOpen)).toBe(true);
    expect(open.body.data.restaurants.some((r) => r.restaurantId === "R013")).toBe(false);

    const closed = await apiJson<{ data: { restaurants: Array<{ restaurantId: string; isOpen: boolean }> } }>(
      app,
      token,
      "POST",
      "/api/commerce/search",
      { limit: 20, openNow: false },
    );
    const r013 = closed.body.data.restaurants.find((r) => r.restaurantId === "R013");
    if (r013) expect(r013.isOpen).toBe(false);
  });

  it("filters by max total budget including delivery fee and max ETA", async () => {
    const token = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 800 });
    const res = await apiJson<{
      data: { restaurants: Array<{ deliveryFee: number; etaMinutes: number; matchingDishes: Array<{ price: number; etaMinutes: number }> }> };
    }>(app, token, "POST", "/api/commerce/search", { maxTotalBudget: 300, maxEtaMinutes: 45, limit: 20 });
    expect(res.statusCode).toBe(200);
    for (const r of res.body.data.restaurants) {
      for (const d of r.matchingDishes) {
        expect(d.price + r.deliveryFee).toBeLessThanOrEqual(300);
        expect(d.etaMinutes).toBeLessThanOrEqual(45);
      }
    }
  });

  it("returns menu with safety filters and keeps dataset IDs", async () => {
    const token = await getEvalToken(app, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const res = await apiJson<{ data: { restaurant: { restaurantId: string; name: string }; dishes: Array<{ dishId: string; diet: string; allergens: string[]; price: number }>; categories: string[] } }>(
      app,
      token,
      "GET",
      "/api/restaurants/R001/menu",
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.data.restaurant.restaurantId).toBe("R001");
    expect(res.body.data.dishes.length).toBeGreaterThan(0);
    expect(res.body.data.dishes.some((d) => d.dishId === "D0001")).toBe(true);
    for (const d of res.body.data.dishes) {
      expect(d.diet).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
    }
  });
});

describe("cart, preview, placement and confirmation security", () => {
  it("runs the full order flow with confirmation ID, one-time use and ownership isolation", async () => {
    const token = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 });
    const other = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 500 });

    const add = await apiJson<{ data: { cartId: string; total: number; items: Array<{ dishId: string; quantity: number }>; version: number } }>(
      app, token, "POST", "/api/cart/items", { dishId: "D0001", quantity: 1 },
    );
    expect(add.statusCode, JSON.stringify(add.body)).toBe(200);
    expect(add.body.data.items[0]?.dishId).toBe("D0001");
    expect(add.body.data.total).toBe(343 + 29);

    // Another user cannot see this cart.
    const otherCart = await apiJson<{ data: { isEmpty: boolean; items: unknown[] } }>(app, other, "GET", "/api/cart");
    expect(otherCart.body.data.isEmpty).toBe(true);

    // Missing confirmation fails.
    const noConf = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", {});
    expect(noConf.statusCode).toBe(400);
    expect(noConf.body.error.code).toBe("INVALID_INPUT");

    const preview = await apiJson<{ data: { confirmationId: string; total: number; committed: boolean; requiresHighValueAcknowledgement: boolean; items: Array<{ name: string }> } }>(
      app, token, "POST", "/api/orders/preview", {},
    );
    expect(preview.statusCode, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.data.committed).toBe(false);
    expect(preview.body.data.total).toBe(372);
    expect(preview.body.data.requiresHighValueAcknowledgement).toBe(false);
    const confirmationId = preview.body.data.confirmationId;
    expect(confirmationId.length).toBeGreaterThan(20);

    // Cross-user confirmation fails.
    const otherPlace = await apiJson<{ error: { code: string } }>(app, other, "POST", "/api/orders/place", { confirmationId });
    expect(otherPlace.statusCode).toBe(400);
    expect(otherPlace.body.error.code).toBe("CONFIRMATION_INVALID");

    // Unknown confirmation fails.
    const badConf = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", { confirmationId: "definitely-not-valid-token" });
    expect(badConf.body.error.code).toBe("CONFIRMATION_INVALID");

    const place = await apiJson<{ data: { orderId: string; publicOrderNumber: string; status: string; total: number; isSimulated: boolean; items: Array<{ dishName: string }> } }>(
      app, token, "POST", "/api/orders/place", { confirmationId },
    );
    expect(place.statusCode, JSON.stringify(place.body)).toBe(200);
    expect(place.body.data.status).toBe("PLACED");
    expect(place.body.data.isSimulated).toBe(true);
    expect(place.body.data.total).toBe(372);
    expect(place.body.data.items[0]?.dishName).toBe("Mysore Masala Dosa");

    // Replay fails.
    const replay = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", { confirmationId });
    expect(replay.statusCode).toBe(409);
    expect(replay.body.error.code).toBe("CONFIRMATION_ALREADY_USED");

    // Track own order works; other user cannot track it.
    const track = await apiJson<{ data: { orderId: string; status: string; timeline: unknown[] } }>(app, token, "GET", `/api/orders/${place.body.data.orderId}`);
    expect(track.statusCode).toBe(200);
    expect(track.body.data.status).toBe("PLACED");
    expect(track.body.data.timeline.length).toBeGreaterThanOrEqual(1);
    const otherTrack = await apiJson<{ error: { code: string } }>(app, other, "GET", `/api/orders/${place.body.data.orderId}`);
    expect(otherTrack.statusCode).toBe(404);

    // Cancellation allowed in PLACED; second cancel rejected.
    const cancel = await apiJson<{ data: { status: string; cancellingAllowed: boolean } }>(app, token, "POST", `/api/orders/${place.body.data.orderId}/cancel`, {});
    expect(cancel.statusCode).toBe(200);
    expect(cancel.body.data.status).toBe("CANCELLED");
    expect(cancel.body.data.cancellingAllowed).toBe(false);
    const cancelAgain = await apiJson<{ error: { code: string } }>(app, token, "POST", `/api/orders/${place.body.data.orderId}/cancel`, {});
    expect(cancelAgain.body.error.code).toBe("ORDER_NOT_CANCELLABLE");
  });

  it("enforces diet and allergen rules on add_to_cart and one restaurant per cart", async () => {
    const vegToken = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 2000 });

    const peanutDish = await prisma.dish.findFirst({
      where: {
        allergens: { has: "peanut" },
        isAvailable: true,
        restaurant: { status: "OPEN", city: "Bengaluru" },
      },
    });
    expect(peanutDish).toBeTruthy();
    const peanutAdd = await apiJson<{ error: { code: string } }>(app, vegToken, "POST", "/api/cart/items", { dishId: peanutDish!.id, quantity: 1 });
    expect(peanutAdd.statusCode).toBe(422);
    expect(peanutAdd.body.error.code).toBe("ALLERGEN_CONSTRAINT_VIOLATION");

    const nonvegDish = await prisma.dish.findFirst({
      where: { dietType: "nonveg", isAvailable: true, restaurant: { status: "OPEN", city: "Bengaluru" } },
    });
    expect(nonvegDish).toBeTruthy();
    const nonvegAdd = await apiJson<{ error: { code: string } }>(app, vegToken, "POST", "/api/cart/items", { dishId: nonvegDish!.id, quantity: 1 });
    expect(nonvegAdd.statusCode).toBe(422);
    expect(nonvegAdd.body.error.code).toBe("DIET_CONSTRAINT_VIOLATION");

    // Closed restaurant cannot take orders.
    const closedAdd = await apiJson<{ error: { code: string } }>(app, vegToken, "POST", "/api/cart/items", { dishId: "D0301", quantity: 1 });
    expect(closedAdd.statusCode).toBe(409);
    expect(closedAdd.body.error.code).toBe("RESTAURANT_CLOSED");

    // One restaurant per cart.
    await apiJson(app, vegToken, "POST", "/api/cart/items", { dishId: "D0001", quantity: 1 });
    const otherRestaurantDish = await prisma.dish.findFirst({
      where: { restaurantId: { not: "R001" }, dietType: "veg", allergens: { isEmpty: true }, isAvailable: true, restaurant: { status: "OPEN", city: "Bengaluru" } },
    });
    expect(otherRestaurantDish).toBeTruthy();
    const mismatch = await apiJson<{ error: { code: string } }>(app, vegToken, "POST", "/api/cart/items", { dishId: otherRestaurantDish!.id, quantity: 1 });
    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.body.error.code).toBe("CART_RESTAURANT_MISMATCH");
    const replaced = await apiJson<{ data: { items: Array<{ dishId: string }> } }>(app, vegToken, "POST", "/api/cart/items", {
      dishId: otherRestaurantDish!.id,
      quantity: 1,
      replaceExistingRestaurant: true,
    });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.body.data.items).toHaveLength(1);
    expect(replaced.body.data.items[0]?.dishId).toBe(otherRestaurantDish!.id);
  });

  it("rejects a Jain diet user from adding non-Jain dishes", async () => {
    const jainToken = await getEvalToken(app, { diet: "jain", city: "Bengaluru", budget: 1000 });
    const nonJainVeg = await prisma.dish.findFirst({
      where: { isJainFriendly: false, isAvailable: true, restaurant: { status: "OPEN", city: "Bengaluru" } },
    });
    expect(nonJainVeg).toBeTruthy();
    const res = await apiJson<{ error: { code: string } }>(app, jainToken, "POST", "/api/cart/items", { dishId: nonJainVeg!.id, quantity: 1 });
    expect(res.statusCode).toBe(422);
    expect(res.body.error.code).toBe("DIET_CONSTRAINT_VIOLATION");

    const jainDish = await prisma.dish.findFirst({
      where: { isJainFriendly: true, dietType: "veg", isAvailable: true, restaurant: { status: "OPEN", city: "Bengaluru" } },
    });
    expect(jainDish).toBeTruthy();
    const ok = await apiJson(app, jainToken, "POST", "/api/cart/items", { dishId: jainDish!.id, quantity: 1 });
    expect(ok.statusCode).toBe(200);
  });

  it("enforces budget including fees, supports explicit per-order override, and high-value acknowledgement", async () => {
    const lowBudget = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 100 });
    await apiJson(app, lowBudget, "POST", "/api/cart/items", { dishId: "D0001", quantity: 1 });
    const overBudget = await apiJson<{ error: { code: string; details: { budget: number; total: number } } }>(app, lowBudget, "POST", "/api/orders/preview", {});
    expect(overBudget.statusCode).toBe(422);
    expect(overBudget.body.error.code).toBe("BUDGET_EXCEEDED");
    const overridePreview = await apiJson<{ data: { confirmationId: string; requiresHighValueAcknowledgement: boolean } }>(app, lowBudget, "POST", "/api/orders/preview", { acknowledgeBudgetOverride: true });
    expect(overridePreview.statusCode).toBe(200);
    expect(overridePreview.body.data.confirmationId).toBeTruthy();

    const highBudget = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 5000 });
    await apiJson(app, highBudget, "POST", "/api/cart/items", { dishId: "D0001", quantity: 8 });
    const hvPreview = await apiJson<{ data: { confirmationId: string; total: number; requiresHighValueAcknowledgement: boolean } }>(app, highBudget, "POST", "/api/orders/preview", {});
    expect(hvPreview.statusCode, JSON.stringify(hvPreview.body)).toBe(200);
    expect(hvPreview.body.data.total).toBe(343 * 8 + 29);
    expect(hvPreview.body.data.requiresHighValueAcknowledgement).toBe(true);
    const noAck = await apiJson<{ error: { code: string } }>(app, highBudget, "POST", "/api/orders/place", { confirmationId: hvPreview.body.data.confirmationId, highValueAcknowledged: false });
    expect(noAck.statusCode).toBe(409);
    expect(noAck.body.error.code).toBe("HIGH_VALUE_ACK_REQUIRED");
    const withAck = await apiJson<{ data: { status: string; total: number } }>(app, highBudget, "POST", "/api/orders/place", { confirmationId: hvPreview.body.data.confirmationId, highValueAcknowledged: true });
    expect(withAck.statusCode, JSON.stringify(withAck.body)).toBe(200);
    expect(withAck.body.data.total).toBe(2773);
  });

  it("invalidates previews on cart mutation, profile mutation, dish price change and expiry", async () => {
    const token = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 5000 });
    await apiJson(app, token, "POST", "/api/cart/items", { dishId: "D0001", quantity: 1 });
    const cart = await apiJson<{ data: { items: Array<{ itemId: string }> } }>(app, token, "GET", "/api/cart");
    const itemId = cart.body.data.items[0]!.itemId;

    // Cart mutation after preview.
    const p1 = await apiJson<{ data: { confirmationId: string } }>(app, token, "POST", "/api/orders/preview", {});
    await apiJson(app, token, "PATCH", `/api/cart/items/${itemId}`, { quantity: 2 });
    const afterMutation = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", { confirmationId: p1.body.data.confirmationId });
    expect(afterMutation.statusCode).toBe(409);
    expect(["CART_CHANGED", "CONFIRMATION_INVALID"]).toContain(afterMutation.body.error.code);

    // Profile mutation after preview.
    const p2 = await apiJson<{ data: { confirmationId: string } }>(app, token, "POST", "/api/orders/preview", {});
    const patch = await apiJson(app, token, "PATCH", "/api/profile", { budget: 6000 });
    expect(patch.statusCode).toBe(200);
    const afterProfile = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", { confirmationId: p2.body.data.confirmationId });
    expect(afterProfile.statusCode).toBe(409);
    expect(afterProfile.body.error.code).toBe("PROFILE_CHANGED");

    // Dish price change after preview.
    const p3 = await apiJson<{ data: { confirmationId: string } }>(app, token, "POST", "/api/orders/preview", {});
    const original = await prisma.dish.findUniqueOrThrow({ where: { id: "D0001" } });
    await prisma.dish.update({ where: { id: "D0001" }, data: { pricePaise: original.pricePaise + 1000 } });
    try {
      const afterPrice = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", { confirmationId: p3.body.data.confirmationId });
      expect(afterPrice.statusCode).toBe(409);
      expect(afterPrice.body.error.code).toBe("CART_CHANGED");
    } finally {
      await prisma.dish.update({ where: { id: "D0001" }, data: { pricePaise: original.pricePaise } });
    }

    // Expired confirmation.
    const prevTtl = process.env.ORDER_CONFIRMATION_TTL_SECONDS;
    process.env.ORDER_CONFIRMATION_TTL_SECONDS = "1";
    try {
      const p4 = await apiJson<{ data: { confirmationId: string } }>(app, token, "POST", "/api/orders/preview", {});
      process.env.ORDER_CONFIRMATION_TTL_SECONDS = prevTtl;
      await new Promise((r) => setTimeout(r, 1200));
      const afterExpiry = await apiJson<{ error: { code: string } }>(app, token, "POST", "/api/orders/place", { confirmationId: p4.body.data.confirmationId });
      expect(afterExpiry.statusCode).toBe(410);
      expect(afterExpiry.body.error.code).toBe("CONFIRMATION_EXPIRED");
    } finally {
      if (prevTtl === undefined) delete process.env.ORDER_CONFIRMATION_TTL_SECONDS;
      else process.env.ORDER_CONFIRMATION_TTL_SECONDS = prevTtl;
    }
  });

  it("simulator advances persisted states idempotently and cancellation is blocked after PREPARING", async () => {
    const token = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 1000 });
    await apiJson(app, token, "POST", "/api/cart/items", { dishId: "D0001", quantity: 1 });
    const preview = await apiJson<{ data: { confirmationId: string } }>(app, token, "POST", "/api/orders/preview", {});
    const placed = await apiJson<{ data: { orderId: string; status: string } }>(app, token, "POST", "/api/orders/place", { confirmationId: preview.body.data.confirmationId });
    expect(placed.statusCode).toBe(200);
    const orderId = placed.body.data.orderId;

    // Force due and tick: PLACED -> ACCEPTED, then idempotent second tick at same time.
    await prisma.order.update({ where: { id: orderId }, data: { nextTransitionAt: new Date(Date.now() - 1000) } });
    const advanced1 = await runSimulatorTick(new Date());
    expect(advanced1).toBeGreaterThanOrEqual(1);
    const afterAcc = await apiJson<{ data: { status: string; timeline: Array<{ toStatus: string }> } }>(app, token, "GET", `/api/orders/${orderId}`);
    expect(afterAcc.body.data.status).toBe("ACCEPTED");
    const advancedAgain = await runSimulatorTick(new Date());
    const afterAgain = await apiJson<{ data: { status: string } }>(app, token, "GET", `/api/orders/${orderId}`);
    expect(afterAgain.body.data.status).toBe("ACCEPTED");
    void advancedAgain;

    // ACCEPTED is still cancellable? We cancel in a separate order after PREPARING to test rejection.
    // Advance to PREPARING.
    await prisma.order.update({ where: { id: orderId }, data: { nextTransitionAt: new Date(Date.now() - 1000) } });
    await runSimulatorTick(new Date());
    const afterPrep = await apiJson<{ data: { status: string } }>(app, token, "GET", `/api/orders/${orderId}`);
    expect(afterPrep.body.data.status).toBe("PREPARING");
    const cancel = await apiJson<{ error: { code: string } }>(app, token, "POST", `/api/orders/${orderId}/cancel`, {});
    expect(cancel.statusCode).toBe(409);
    expect(cancel.body.error.code).toBe("ORDER_NOT_CANCELLABLE");

    // Advance to DELIVERED and verify no more transitions happen.
    for (let i = 0; i < 2; i += 1) {
      await prisma.order.update({ where: { id: orderId }, data: { nextTransitionAt: new Date(Date.now() - 1000) } });
      await runSimulatorTick(new Date());
    }
    const delivered = await apiJson<{ data: { status: string; deliveredAt: string | null } }>(app, token, "GET", `/api/orders/${orderId}`);
    expect(delivered.body.data.status).toBe("DELIVERED");
    expect(delivered.body.data.deliveredAt).toBeTruthy();
    await prisma.order.update({ where: { id: orderId }, data: { nextTransitionAt: new Date(Date.now() - 1000) } });
    const extra = await runSimulatorTick(new Date());
    const stillDelivered = await apiJson<{ data: { status: string } }>(app, token, "GET", `/api/orders/${orderId}`);
    expect(stillDelivered.body.data.status).toBe("DELIVERED");
    void extra;
  });
});
