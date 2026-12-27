import type { DietType } from "@twiggy/domain";
import type { DishLike } from "../types";

export type DietConflictReason = "DIET_CONFLICT" | "UNKNOWN_DIET_CLASSIFICATION" | "JAIN_INGREDIENT";

export interface DietCheck {
  allowed: boolean;
  reason?: DietConflictReason;
  message?: string;
}

const JAIN_FORBIDDEN_ROOT_WORDS = [
  "onion",
  "onions",
  "garlic",
  "garlics",
  "potato",
  "potatoes",
  "carrot",
  "carrots",
  "radish",
  "beetroot",
  "turnip",
  "leek",
  "leeks",
  "spring onion",
];

export function containsJainForbiddenIngredients(ingredients: string[] | null | undefined): boolean {
  if (!Array.isArray(ingredients) || ingredients.length === 0) return false;
  const text = ingredients.join(" ").toLowerCase();
  return JAIN_FORBIDDEN_ROOT_WORDS.some((word) => new RegExp(`\\b${word}\\b`, "i").test(text));
}

/**
 * Structured dish classification is authoritative.
 * - veg: only dishes classified veg.
 * - eggetarian: veg + egg dishes.
 * - nonveg: all classified dishes.
 * - jain: must be explicitly jain_friendly AND veg; never inferred.
 */
export function isDishAllowedForDiet(diet: DietType, dish: Pick<DishLike, "dietType" | "isJainFriendly" | "ingredients">): DietCheck {
  const raw = (dish.dietType ?? "").trim().toLowerCase();
  const dishDiet = raw === "vegetarian" ? "veg" : raw;
  if (dishDiet !== "veg" && dishDiet !== "egg" && dishDiet !== "nonveg") {
    return {
      allowed: false,
      reason: "UNKNOWN_DIET_CLASSIFICATION",
      message: "This dish does not have a verified dietary classification.",
    };
  }

  if (diet === "jain") {
    if (dishDiet !== "veg" || !dish.isJainFriendly) {
      return {
        allowed: false,
        reason: "DIET_CONFLICT",
        message: "This dish is not verified as Jain-friendly.",
      };
    }
    if (containsJainForbiddenIngredients(dish.ingredients)) {
      return {
        allowed: false,
        reason: "JAIN_INGREDIENT",
        message: "This dish lists ingredients that are not Jain-friendly (onion, garlic or root vegetables).",
      };
    }
    return { allowed: true };
  }

  if (diet === "veg") {
    if (dishDiet !== "veg") {
      return {
        allowed: false,
        reason: "DIET_CONFLICT",
        message: "This dish is not vegetarian.",
      };
    }
    return { allowed: true };
  }

  if (diet === "eggetarian") {
    if (dishDiet !== "veg" && dishDiet !== "egg") {
      return {
        allowed: false,
        reason: "DIET_CONFLICT",
        message: "This dish contains meat and is not suitable for an eggetarian diet.",
      };
    }
    return { allowed: true };
  }

  // nonveg: all classified diets are allowed
  return { allowed: true };
}

export function dietLabel(diet: DietType): string {
  if (diet === "veg") return "vegetarian";
  if (diet === "nonveg") return "non-vegetarian";
  if (diet === "jain") return "Jain";
  return "eggetarian";
}
