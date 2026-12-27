import type {
  CartOutput,
  DishOutput,
  GetMenuOutput,
  GroupOrderOutput,
  GroupOrderView,
  MomentOutput,
  OrderOutput,
  PreviewOutput,
  ProfileOutput,
  RestaurantResult,
  SearchRestaurantsOutput,
  UserMemoryOutput,
} from "@twiggy/contracts";

export type {
  CartOutput,
  DishOutput,
  GetMenuOutput,
  GroupOrderOutput,
  GroupOrderView,
  MomentOutput,
  OrderOutput,
  PreviewOutput,
  ProfileOutput,
  RestaurantResult,
  SearchRestaurantsOutput,
  UserMemoryOutput,
};

export interface RecommendationItem {
  dishId: string;
  restaurantId: string;
  name: string;
  restaurantName: string;
  price: number;
  deliveryFee: number;
  etaMinutes: number;
  diet: string;
  spiceLevel: number;
  allergens: string[];
  isJainFriendly: boolean;
  rating: number;
  why: string[];
}

export interface FeaturedRestaurant {
  restaurantId: string;
  name: string;
  cuisines: string[];
  city: string;
  description: string;
  rating: number;
  priceTier: number;
  imageUrl: string;
  isOpen: boolean;
}

export type GenieStage =
  | "IDLE"
  | "UNDERSTANDING"
  | "NEEDS_CLARIFICATION"
  | "SEARCHING"
  | "RECOMMENDING"
  | "EDITING_CART"
  | "CART_READY"
  | "PREVIEWING"
  | "AWAITING_CONFIRMATION"
  | "PLACING_ORDER"
  | "ORDER_PLACED"
  | "TRACKING"
  | "ERROR";

export type ChatCard =
  | { kind: "recommendations"; data: { recommendations: RecommendationItem[]; appliedConstraints?: Record<string, unknown> } }
  | { kind: "clarification"; data: { question: string; suggestions?: string[]; noSafeMatch?: boolean } }
  | { kind: "cart"; data: { cart: CartOutput } }
  | { kind: "cart-preview"; data: PreviewOutput }
  | { kind: "order-success"; data: { order: OrderOutput; live?: boolean } }
  | { kind: "order-status"; data: { order: OrderOutput; live?: boolean } }
  | { kind: "group-order"; data: { group: GroupOrderOutput } };

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "text-delta"; text: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; label: string; input: Record<string, unknown> }
  | {
      type: "tool-result";
      toolCallId: string;
      toolName: string;
      label: string;
      ok: boolean;
      summary: string;
      durationMs: number;
    }
  | { type: "card"; kind: ChatCard["kind"]; data: Record<string, unknown> }
  | { type: "state"; stage: GenieStage }
  | { type: "usage"; inputTokens: number; outputTokens: number }
  | {
      type: "done";
      sessionId: string;
      message: string;
      stage: GenieStage;
      preview: { confirmationId: string; expiresAt: string; total: number; requiresHighValueAcknowledgement: boolean; highValueThreshold: number } | null;
    }
  | { type: "error"; code: string; message: string };

export interface TraceStep {
  id: string;
  toolName: string;
  label: string;
  input: Record<string, unknown>;
  status: "running" | "done" | "error";
  summary?: string;
  durationMs?: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  cards: ChatCard[];
  error?: string;
  pending?: boolean;
}

export interface SessionMessage {
  id: string;
  role: string;
  content: string;
  createdAt: string;
}
