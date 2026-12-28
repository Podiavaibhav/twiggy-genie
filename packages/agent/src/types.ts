import type { DietType } from "@twiggy/domain";
import type { PreviewOutput } from "@twiggy/contracts";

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

export interface RecommendationItem {
  dishId: string;
  restaurantId: string;
  name: string;
  restaurantName: string;
  price: number;
  deliveryFee: number;
  etaMinutes: number;
  diet: DietType;
  spiceLevel: number;
  allergens: string[];
  isJainFriendly: boolean;
  rating: number;
  why: string[];
}

export interface GenieConstraints {
  city?: string;
  diet?: DietType;
  allergens: string[];
  maxDishPrice?: number;
  maxTotalBudget?: number;
  maxEtaMinutes?: number;
  cuisines: string[];
  spiceLevel?: number;
  maxSpiceLevel?: number;
  quantity?: number;
  partySize?: number;
  query?: string;
}

export interface PendingSwitch {
  dishId: string;
  quantity: number;
  autoPlace?: boolean;
  budgetOverrideApproved?: boolean;
  highValueAcknowledged?: boolean;
}

export interface PendingUsual {
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  publicOrderNumber: string;
  items: Array<{ dishId: string; name: string; quantity: number }>;
  estimatedTotal?: number;
  budgetOverrideApproved?: boolean;
  highValueAcknowledged?: boolean;
}

export interface PendingSwap {
  targetItemId: string;
  targetName: string;
  quantity: number;
  candidateDishId: string;
  candidateName: string;
  candidateRestaurantName: string;
  candidatePrice: number;
  candidateSpice: number;
  estimatedTotal?: number;
  budgetOverrideApproved?: boolean;
  highValueAcknowledged?: boolean;
}

export interface GenieState {
  stage: GenieStage;
  constraints: GenieConstraints;
  selectedRestaurantId?: string;
  selectedDishIds: string[];
  lastRecommendations: RecommendationItem[];
  lastSelectedDishId?: string;
  lastPreviewConfirmationId?: string;
  lastPreviewExpiresAt?: string;
  lastPreviewTotal?: number;
  lastPreviewTurn?: number;
  lastPreviewRequiresHighValue: boolean;
  awaitingHighValueAcknowledgement: boolean;
  highValueAcknowledged: boolean;
  pendingBudgetOverride: boolean;
  pendingBudgetRequiresHighValue?: boolean;
  budgetOverrideApproved: boolean;
  pendingSwitch?: PendingSwitch;
  pendingSwap?: PendingSwap;
  pendingUsual?: PendingUsual;
  lastOrderId?: string;
  lastToolResults: Record<string, unknown>;
  turnCount: number;
}

export interface AgentPreviewSummary {
  confirmationId: string;
  expiresAt: string;
  total: number;
  requiresHighValueAcknowledgement: boolean;
  highValueThreshold: number;
}

export type AgentEvent =
  | { type: "session"; sessionId: string }
  | { type: "text-delta"; text: string }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      label: string;
      input: Record<string, unknown>;
    }
  | {
      type: "tool-result";
      toolCallId: string;
      toolName: string;
      label: string;
      ok: boolean;
      summary: string;
      durationMs: number;
    }
  | {
      type: "card";
      kind:
        | "recommendations"
        | "clarification"
        | "cart"
        | "cart-preview"
        | "order-success"
        | "order-status"
        | "group-order";
      data: Record<string, unknown>;
    }
  | { type: "state"; stage: GenieStage }
  | { type: "usage"; inputTokens: number; outputTokens: number }
  | {
      type: "done";
      sessionId: string;
      message: string;
      stage: GenieStage;
      preview: AgentPreviewSummary | null;
    }
  | { type: "error"; code: string; message: string };

export function defaultState(): GenieState {
  return {
    stage: "IDLE",
    constraints: { allergens: [], cuisines: [] },
    selectedDishIds: [],
    lastRecommendations: [],
    lastPreviewRequiresHighValue: false,
    awaitingHighValueAcknowledgement: false,
    highValueAcknowledged: false,
    pendingBudgetOverride: false,
    budgetOverrideApproved: false,
    lastToolResults: {},
    turnCount: 0,
  };
}

export function mergeLoadedState(raw: unknown): GenieState {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<GenieState>;
  return {
    ...base,
    ...obj,
    constraints: {
      ...base.constraints,
      ...(obj.constraints && typeof obj.constraints === "object" ? obj.constraints : {}),
    },
    selectedDishIds: Array.isArray(obj.selectedDishIds) ? obj.selectedDishIds : [],
    lastRecommendations: Array.isArray(obj.lastRecommendations) ? obj.lastRecommendations : [],
    lastToolResults:
      obj.lastToolResults && typeof obj.lastToolResults === "object" ? obj.lastToolResults : {},
  };
}

export function previewSummaryFromState(state: GenieState): AgentPreviewSummary | null {
  if (!state.lastPreviewConfirmationId || !state.lastPreviewExpiresAt) return null;
  return {
    confirmationId: state.lastPreviewConfirmationId,
    expiresAt: state.lastPreviewExpiresAt,
    total: state.lastPreviewTotal ?? 0,
    requiresHighValueAcknowledgement: state.lastPreviewRequiresHighValue,
    highValueThreshold: Number(process.env.HIGH_VALUE_CONFIRMATION_THRESHOLD ?? 2000),
  };
}

export const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants and checking restrictions",
  get_menu: "Checking menu and ingredients",
  add_to_cart: "Updating your cart",
  view_cart: "Reading your cart",
  preview_order: "Preparing order preview",
  place_order: "Placing order",
  track_order: "Tracking order",
  cancel_order: "Cancelling order",
  update_cart_item: "Updating quantity",
  remove_cart_item: "Removing item",
  list_past_orders: "Checking your past orders",
  start_group_order: "Creating a shared group order link",
  get_group_order: "Checking the group order",
};

export function labelForTool(toolName: string): string {
  return TOOL_LABELS[toolName] ?? "Running tool";
}

export type { PreviewOutput };
