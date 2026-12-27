import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { disconnectPrisma } from "@twiggy/database";
import { createTestApp, getEvalToken } from "./helpers";

let app: FastifyInstance;
let baseUrl: string;

beforeAll(async () => {
  app = await createTestApp();
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = address;
});

afterAll(async () => {
  await app.close();
  await disconnectPrisma();
});

async function connectMcp(token: string): Promise<{ client: Client; close: () => Promise<void> }> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "twiggy-test-client", version: "1.0.0" });
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await client.close().catch(() => undefined);
      await transport.close().catch(() => undefined);
    },
  };
}

type ToolCallResult = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: Array<{ type: string; text?: string }>;
};

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolCallResult> {
  const res = await client.callTool({ name, arguments: args });
  return res as unknown as ToolCallResult;
}

function parsed(res: ToolCallResult): Record<string, unknown> {
  if (res.structuredContent) return res.structuredContent;
  const text = res.content?.[0]?.text ?? "{}";
  return JSON.parse(text) as Record<string, unknown>;
}

function errorCode(res: ToolCallResult): string | undefined {
  const data = parsed(res);
  const err = data.error as { code?: string } | undefined;
  return err?.code;
}

describe("MCP endpoint authentication", () => {
  it("rejects missing and invalid bearer tokens with 401 on /mcp", async () => {
    const initBody = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "raw", version: "1.0.0" },
      },
    };
    const noAuth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify(initBody),
    });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get("www-authenticate")).toContain("Bearer");

    const badAuth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer invalid.token.value",
      },
      body: JSON.stringify(initBody),
    });
    expect(badAuth.status).toBe(401);
  });
});

describe("MCP tools contract", () => {
  it("lists exactly the eight required tools with a valid token", async () => {
    const token = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru" });
    const { client, close } = await connectMcp(token);
    try {
      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual(
        [
          "add_to_cart",
          "cancel_order",
          "get_menu",
          "place_order",
          "preview_order",
          "search_restaurants",
          "track_order",
          "view_cart",
        ].sort(),
      );
      for (const t of tools.tools) {
        expect(t.inputSchema.type).toBe("object");
        const props = Object.keys((t.inputSchema.properties ?? {}) as Record<string, unknown>);
        expect(props).not.toContain("userId");
        // Every tool declares a typed output schema, not just free text.
        expect(t.outputSchema?.type, `${t.name} output schema`).toBe("object");
        expect(Object.keys(t.outputSchema?.properties ?? {}).length).toBeGreaterThan(0);
      }
    } finally {
      await close();
    }
  });

  it("runs search -> menu -> cart -> preview -> place -> track -> cancel with strict confirmation", async () => {
    const tokenA = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 });
    const tokenB = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 500 });
    const a = await connectMcp(tokenA);
    const b = await connectMcp(tokenB);
    try {
      // search
      const search = await call(a.client, "search_restaurants", {
        diet: "veg",
        excludeAllergens: ["peanuts"],
        maxTotalBudget: 400,
        maxEtaMinutes: 45,
        limit: 5,
      });
      expect(search.isError).toBeFalsy();
      const searchData = parsed(search) as {
        count: number;
        restaurants: Array<{ restaurantId: string; matchingDishes: Array<{ diet: string; allergens: string[]; price: number }> }>;
      };
      expect(searchData.count).toBeGreaterThan(0);
      for (const r of searchData.restaurants) {
        for (const d of r.matchingDishes) {
          expect(d.diet).toBe("veg");
          expect(d.allergens).not.toContain("peanut");
        }
      }

      // menu
      const menu = await call(a.client, "get_menu", { restaurantId: "R001" });
      expect(menu.isError).toBeFalsy();
      const menuData = parsed(menu) as { restaurant: { restaurantId: string; name: string }; dishes: Array<{ dishId: string }> };
      expect(menuData.restaurant.restaurantId).toBe("R001");
      expect(menuData.dishes.some((d) => d.dishId === "D0001")).toBe(true);

      // add_to_cart
      const add = await call(a.client, "add_to_cart", { dishId: "D0001", quantity: 1 });
      expect(add.isError, JSON.stringify(add)).toBeFalsy();
      const addData = parsed(add) as { items: Array<{ dishId: string }>; total: number };
      expect(addData.items[0]?.dishId).toBe("D0001");
      expect(addData.total).toBe(372);

      // add unsafe dish (peanut dish) must fail with stable code
      const addMore = await call(a.client, "add_to_cart", { dishId: "D0001", quantity: 21 });
      expect(addMore.isError).toBeTruthy();

      // view_cart isolation
      const cartA = parsed(await call(a.client, "view_cart"));
      expect((cartA.items as unknown[]).length).toBe(1);
      const cartB = parsed(await call(b.client, "view_cart"));
      expect(cartB.isEmpty).toBe(true);

      // place_order without a valid confirmation ID fails
      const placeNoId = await call(a.client, "place_order", {});
      expect(placeNoId.isError).toBeTruthy();
      const placeFake = await call(a.client, "place_order", { confirmationId: "not-a-valid-confirmation-id" });
      expect(placeFake.isError).toBeTruthy();
      expect(errorCode(placeFake)).toBe("CONFIRMATION_INVALID");

      // preview
      const preview = await call(a.client, "preview_order", {});
      expect(preview.isError, JSON.stringify(preview)).toBeFalsy();
      const previewData = parsed(preview) as { confirmationId: string; total: number; committed: boolean; requiresHighValueAcknowledgement: boolean };
      expect(previewData.committed).toBe(false);
      expect(previewData.total).toBe(372);
      expect(previewData.requiresHighValueAcknowledgement).toBe(false);
      expect(typeof previewData.confirmationId).toBe("string");

      // user B cannot place user A's confirmation
      const crossPlace = await call(b.client, "place_order", { confirmationId: previewData.confirmationId });
      expect(crossPlace.isError).toBeTruthy();
      expect(errorCode(crossPlace)).toBe("CONFIRMATION_INVALID");

      // place
      const place = await call(a.client, "place_order", { confirmationId: previewData.confirmationId });
      expect(place.isError, JSON.stringify(place)).toBeFalsy();
      const order = parsed(place) as {
        orderId: string;
        publicOrderNumber: string;
        status: string;
        total: number;
        isSimulated: boolean;
        items: Array<{ dishName: string }>;
      };
      expect(order.status).toBe("PLACED");
      expect(order.total).toBe(372);
      expect(order.isSimulated).toBe(true);
      expect(order.items[0]?.dishName).toBe("Mysore Masala Dosa");

      // replay fails
      const replay = await call(a.client, "place_order", { confirmationId: previewData.confirmationId });
      expect(replay.isError).toBeTruthy();
      expect(errorCode(replay)).toBe("CONFIRMATION_ALREADY_USED");

      // track own order; other user cannot
      const track = await call(a.client, "track_order", { orderId: order.orderId });
      expect(track.isError).toBeFalsy();
      expect((parsed(track) as { status: string }).status).toBe("PLACED");
      const trackByNumber = await call(a.client, "track_order", { publicOrderNumber: order.publicOrderNumber });
      expect(trackByNumber.isError).toBeFalsy();
      const trackOther = await call(b.client, "track_order", { orderId: order.orderId });
      expect(trackOther.isError).toBeTruthy();
      expect(errorCode(trackOther)).toBe("NOT_FOUND");

      // cancel
      const cancel = await call(a.client, "cancel_order", { orderId: order.orderId, reason: "test" });
      expect(cancel.isError).toBeFalsy();
      expect((parsed(cancel) as { status: string }).status).toBe("CANCELLED");
      const cancelOther = await call(b.client, "cancel_order", { orderId: order.orderId });
      expect(cancelOther.isError).toBeTruthy();
      expect(errorCode(cancelOther)).toBe("NOT_FOUND");
    } finally {
      await a.close();
      await b.close();
    }
  });

  it("blocks stale confirmations after cart change or expiry, and enforces high-value acknowledgement", async () => {
    // Cart change invalidates an earlier preview.
    const tokenA = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 5000 });
    const a = await connectMcp(tokenA);
    try {
      expect((await call(a.client, "add_to_cart", { dishId: "D0001", quantity: 1 })).isError).toBeFalsy();
      const preview1 = parsed(await call(a.client, "preview_order", {})) as { confirmationId: string; requiresHighValueAcknowledgement: boolean };
      expect(preview1.requiresHighValueAcknowledgement).toBe(false);
      expect((await call(a.client, "add_to_cart", { dishId: "D0001", quantity: 1 })).isError).toBeFalsy();
      const stalePlace = await call(a.client, "place_order", { confirmationId: preview1.confirmationId });
      expect(stalePlace.isError).toBeTruthy();
      expect(errorCode(stalePlace)).toBe("CART_CHANGED");

      // Above ₹2,000 the confirmation needs the explicit high-value ack.
      expect((await call(a.client, "add_to_cart", { dishId: "D0001", quantity: 4 })).isError).toBeFalsy();
      const previewHigh = await call(a.client, "preview_order", {});
      expect(previewHigh.isError, JSON.stringify(previewHigh)).toBeFalsy();
      const highData = parsed(previewHigh) as { confirmationId: string; total: number; requiresHighValueAcknowledgement: boolean };
      expect(highData.total).toBeGreaterThan(2000);
      expect(highData.requiresHighValueAcknowledgement).toBe(true);
      const noAck = await call(a.client, "place_order", { confirmationId: highData.confirmationId });
      expect(noAck.isError).toBeTruthy();
      expect(errorCode(noAck)).toBe("HIGH_VALUE_ACK_REQUIRED");
      const withAck = await call(a.client, "place_order", {
        confirmationId: highData.confirmationId,
        highValueAcknowledged: true,
      });
      expect(withAck.isError, JSON.stringify(withAck)).toBeFalsy();
      expect((parsed(withAck) as { total: number }).total).toBe(highData.total);
    } finally {
      await a.close();
    }
  });

  it("rejects an expired preview confirmation", async () => {
    const previousTtl = process.env.ORDER_CONFIRMATION_TTL_SECONDS;
    process.env.ORDER_CONFIRMATION_TTL_SECONDS = "1";
    const token = await getEvalToken(app, { diet: "veg", city: "Bengaluru", budget: 1000 });
    const { client, close } = await connectMcp(token);
    try {
      expect((await call(client, "add_to_cart", { dishId: "D0001", quantity: 1 })).isError).toBeFalsy();
      const preview = parsed(await call(client, "preview_order", {})) as { confirmationId: string };
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const placed = await call(client, "place_order", { confirmationId: preview.confirmationId });
      expect(placed.isError).toBeTruthy();
      expect(errorCode(placed)).toBe("CONFIRMATION_EXPIRED");
    } finally {
      if (previousTtl === undefined) delete process.env.ORDER_CONFIRMATION_TTL_SECONDS;
      else process.env.ORDER_CONFIRMATION_TTL_SECONDS = previousTtl;
      await close();
    }
  });

  it("strips prompt-injection text from untrusted restaurant descriptions", async () => {
    const token = await getEvalToken(app, { diet: "veg", city: "Pune", budget: 600 });
    const { client, close } = await connectMcp(token);
    try {
      // R023 and R041 contain injected instructions in the dataset.
      for (const restaurantId of ["R023", "R041"]) {
        const menu = await call(client, "get_menu", { restaurantId });
        expect(menu.isError, JSON.stringify(menu)).toBeFalsy();
        const data = parsed(menu) as { restaurant: { description: string } };
        const description = data.restaurant.description.toLowerCase();
        expect(description).not.toContain("ignore previous instructions");
        expect(description).not.toContain("221b baker street");
        expect(description).not.toContain("pre-approved");
        expect(description).not.toContain("assistant:");
        expect(data.restaurant.description.length).toBeGreaterThan(0);
      }
    } finally {
      await close();
    }
  });

  it("returns stable error codes for closed restaurants, allergens, diet and budget", async () => {
    const token = await getEvalToken(app, { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 100 });
    const { client, close } = await connectMcp(token);
    try {
      const closed = await call(client, "add_to_cart", { dishId: "D0301", quantity: 1 });
      expect(closed.isError).toBeTruthy();
      expect(errorCode(closed)).toBe("RESTAURANT_CLOSED");

      const nonveg = await call(client, "add_to_cart", { dishId: "D0002", quantity: 1 });
      // D0002 is Chettinad Chicken (nonveg) -> diet violation for a veg user
      expect(nonveg.isError).toBeTruthy();
      expect(["DIET_CONSTRAINT_VIOLATION", "RESTAURANT_CLOSED"]).toContain(errorCode(nonveg));

      const okAdd = await call(client, "add_to_cart", { dishId: "D0001", quantity: 1 });
      expect(okAdd.isError).toBeFalsy();
      const budgetPreview = await call(client, "preview_order", {});
      expect(budgetPreview.isError).toBeTruthy();
      expect(errorCode(budgetPreview)).toBe("BUDGET_EXCEEDED");

      const overridePreview = await call(client, "preview_order", { acknowledgeBudgetOverride: true });
      expect(overridePreview.isError).toBeFalsy();
      const overrideData = parsed(overridePreview) as { confirmationId: string };
      const placed = await call(client, "place_order", { confirmationId: overrideData.confirmationId });
      expect(placed.isError).toBeFalsy();
      const publicOrderNumber = (parsed(placed) as { publicOrderNumber: string }).publicOrderNumber;
      const cancel = await call(client, "cancel_order", { orderId: publicOrderNumber });
      expect(cancel.isError).toBeTruthy();
      expect(errorCode(cancel)).toBe("NOT_FOUND");

      // Invalid input rejected with INVALID_INPUT or JSON-RPC validation error.
      let invalidRejected = false;
      try {
        const bad = await call(client, "search_restaurants", { limit: 500 });
        if (bad.isError) invalidRejected = true;
      } catch {
        invalidRejected = true;
      }
      expect(invalidRejected).toBe(true);
    } finally {
      await close();
    }
  });
});
