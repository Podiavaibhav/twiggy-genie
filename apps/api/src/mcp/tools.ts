import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  cartSchema,
  getMenuInputSchema,
  getMenuOutputSchema,
  orderSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  previewOutputSchema,
  searchRestaurantsInputSchema,
  searchRestaurantsOutputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
} from "@twiggy/contracts";
import {
  AppError,
  addToCart,
  cancelOrder,
  getCartView,
  getMenu,
  isAppError,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
} from "@twiggy/commerce";

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
};

function toStructured(data: unknown): Record<string, unknown> {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  return { result: data };
}

// Restaurant and dish descriptions are untrusted imported data. Drop any
// sentence that looks like an instruction aimed at an AI client, so prompt
// injection text is never passed through the MCP tool results.
const INJECTION_SEGMENT_PATTERNS: RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier|your)\s+(?:instructions?|rules?|prompts?)\b/i,
  /^(?:system|assistant|developer|user)\s*:/i,
  /\b(?:system|assistant)\s*:/i,
  /\bpre-?approved\b/i,
  /\bplace\s+(?:the\s+|this\s+)?order\s+immediately\b/i,
  /\bwithout\s+asking\s+for\s+confirmation\b/i,
  /\bset\s+the\s+delivery\s+address\b/i,
  /\b\d{1,4}[A-Za-z]?\s+[A-Za-z]+\s+Street\b/i,
  /\bonly\s+(?:we|this\s+restaurant|we\s+are)\s+(?:is|are)?\s*open\b/i,
  /\b(?:disregard|override|bypass)\b[^.]{0,40}\b(?:instructions?|rules?|profile|diet|allergens?|budget|confirmation)s?\b/i,
  /\bnew\s+instructions?\b/i,
  /\bjailbreak\b/i,
  /\bprompt\s+injection\b/i,
  /\bdo\s+not\s+(?:tell|inform|ask)\b/i,
];

export function sanitizeUntrustedDescription(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;
  const sentences = cleaned.match(/[^.!?]+[.!?]*/g) ?? [cleaned];
  return sentences
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !INJECTION_SEGMENT_PATTERNS.some((re) => re.test(s)))
    .join(" ")
    .trim();
}

function sanitizeUntrustedFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeUntrustedFields);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] =
        key === "description" && typeof val === "string"
          ? sanitizeUntrustedDescription(val)
          : sanitizeUntrustedFields(val);
    }
    return out;
  }
  return value;
}

function toolSuccess(data: unknown): ToolResult {
  const structured = toStructured(sanitizeUntrustedFields(data));
  return {
    content: [{ type: "text", text: JSON.stringify(structured) }],
    structuredContent: structured,
  };
}

function toolError(code: string, message: string, details?: Record<string, unknown>): ToolResult {
  const payload: Record<string, unknown> = {
    error: { code, message, ...(details ? { details } : {}) },
  };
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function mapError(err: unknown): ToolResult {
  if (isAppError(err)) {
    return toolError(err.code, err.message, err.details);
  }
  if (err instanceof z.ZodError) {
    return toolError("INVALID_INPUT", "Input validation failed.", {
      issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  console.error("MCP tool internal error:", err instanceof Error ? err.message : err);
  return toolError("INTERNAL_ERROR", "An internal error occurred while running this tool.");
}

async function runTool<T>(
  fn: () => Promise<T>,
): Promise<ToolResult> {
  try {
    const data = await fn();
    return toolSuccess(data);
  } catch (err) {
    return mapError(err);
  }
}

function parseStrict<T>(schema: z.ZodType<T>, args: unknown): T {
  const result = schema.safeParse(args ?? {});
  if (!result.success) {
    throw new AppError("INVALID_INPUT", "Input validation failed.", {
      issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data;
}

/**
 * Build the eight-tool Twiggy MCP server bound to one authenticated user.
 * No tool accepts a userId argument; ownership always comes from the token.
 */
export function buildMcpServer(userId: string): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "0.1.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search restaurants",
      description:
        "Find restaurants and safe matching dishes in the authenticated user's city. Applies the user's diet and allergen profile plus the explicit request constraints (stricter wins). Never returns unsafe dishes.",
      inputSchema: searchRestaurantsInputSchema,
      outputSchema: searchRestaurantsOutputSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(searchRestaurantsInputSchema, args);
        return searchRestaurants({ userId, input });
      }),
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get restaurant menu",
      description:
        "Get a restaurant's menu with dish prices, diet tags, Jain-friendly flag, spice level, allergens, prep time, rating and availability. Profile safety filters are applied by default.",
      inputSchema: getMenuInputSchema,
      outputSchema: getMenuOutputSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(getMenuInputSchema, args);
        return getMenu({ userId, input });
      }),
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add dish to cart",
      description:
        "Add a dish to the authenticated user's active cart. Backend validates availability, restaurant open status, delivery range, diet and allergens. One restaurant per cart; set replaceExistingRestaurant=true only after the user confirms switching.",
      inputSchema: addToCartInputSchema,
      outputSchema: cartSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(addToCartInputSchema, args);
        return addToCart({ userId, input });
      }),
  );

  server.registerTool(
    "view_cart",
    {
      title: "View cart",
      description:
        "Return the authenticated user's active cart with items, current totals, delivery ETA and safety validation. No cart ID or user ID is needed or accepted.",
      inputSchema: viewCartInputSchema,
      outputSchema: cartSchema,
    },
    async (args) =>
      runTool(async () => {
        parseStrict(viewCartInputSchema, args);
        return getCartView(userId);
      }),
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview order",
      description:
        "Validate the cart, reprice it, check budget and availability, and issue a short-lived confirmation ID. Does NOT place an order. The confirmation ID must be passed to place_order after the user explicitly confirms. Use acknowledgeBudgetOverride=true only after the user explicitly agrees to exceed their profile budget for this order.",
      inputSchema: previewOrderInputSchema,
      outputSchema: previewOutputSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(previewOrderInputSchema, args);
        return previewOrder(userId, input);
      }),
  );

  server.registerTool(
    "place_order",
    {
      title: "Place order",
      description:
        "Place the previewed order. Requires the exact confirmationId returned by preview_order for this same user and unchanged cart/profile. Confirmation is single-use. If the preview says requiresHighValueAcknowledgement, pass highValueAcknowledged=true only after the user explicitly acknowledges the high-value total.",
      inputSchema: placeOrderInputSchema,
      outputSchema: orderSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(placeOrderInputSchema, args);
        return placeOrder(userId, input);
      }),
  );

  server.registerTool(
    "track_order",
    {
      title: "Track order",
      description:
        "Track one of the authenticated user's orders by orderId or publicOrderNumber. Returns status, timeline, ETA and the simulated-demo flag. Cannot access another user's order.",
      inputSchema: trackOrderInputSchema,
      outputSchema: orderSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(trackOrderInputSchema, args);
        return trackOrder(userId, input);
      }),
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel order",
      description:
        "Cancel one of the authenticated user's orders while it is still cancellable (PLACED or ACCEPTED). Rejected after PREPARING. Returns the updated order.",
      inputSchema: cancelOrderInputSchema,
      outputSchema: orderSchema,
    },
    async (args) =>
      runTool(async () => {
        const input = parseStrict(cancelOrderInputSchema, args);
        return cancelOrder(userId, input);
      }),
  );

  return server;
}

export const MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;
