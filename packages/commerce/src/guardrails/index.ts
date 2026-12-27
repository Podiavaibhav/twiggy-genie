import { mergeDiets, type DietType } from "@twiggy/domain";
import type { DishLike, ProfileLike, SafetyContext } from "../types";
import {
  allergenConflictMessage,
  allergenDisplayLabel,
  getDishAllergenConflicts,
  normalizeAllergenList,
  type AllergenConflict,
} from "./allergens";
import { isDishAllowedForDiet, type DietCheck } from "./diet";

export * from "./allergens";
export * from "./diet";

export type DishSafetyCode = "ALLERGEN_CONSTRAINT_VIOLATION" | "DIET_CONSTRAINT_VIOLATION";

export interface DishSafetyResult {
  allowed: boolean;
  code: DishSafetyCode | null;
  reason: "ALLERGEN_CONFLICT" | "DIET_CONFLICT" | null;
  message: string | null;
  conflicts: AllergenConflict[];
  diet: DietCheck;
}

export interface CartViolation {
  dishId: string;
  name: string;
  code: DishSafetyCode | "DISH_UNAVAILABLE";
  reason: string;
  message: string;
  conflicts: AllergenConflict[];
  diet: DietCheck;
}

export function validateDishForUser(
  context: Pick<SafetyContext, "diet" | "allergens">,
  dish: Pick<DishLike, "id" | "name" | "dietType" | "isJainFriendly" | "ingredients" | "allergens" | "mayContainAllergens">,
): DishSafetyResult {
  const conflicts = getDishAllergenConflicts(context.allergens, dish);
  const diet = isDishAllowedForDiet(context.diet, dish);

  if (conflicts.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_CONSTRAINT_VIOLATION",
      reason: "ALLERGEN_CONFLICT",
      message: allergenConflictMessage(conflicts),
      conflicts,
      diet,
    };
  }
  if (!diet.allowed) {
    return {
      allowed: false,
      code: "DIET_CONSTRAINT_VIOLATION",
      reason: "DIET_CONFLICT",
      message: diet.message ?? "This dish does not fit your dietary restrictions.",
      conflicts: [],
      diet,
    };
  }
  return { allowed: true, code: null, reason: null, message: null, conflicts: [], diet };
}

export function validateCartForUser(
  context: Pick<SafetyContext, "diet" | "allergens">,
  items: Array<{ dish: DishLike; name?: string }>,
): { allowed: boolean; violations: CartViolation[] } {
  const violations: CartViolation[] = [];
  for (const item of items) {
    const result = validateDishForUser(context, item.dish);
    if (!result.allowed && result.code) {
      violations.push({
        dishId: item.dish.id,
        name: item.name ?? item.dish.name,
        code: result.code,
        reason: result.reason ?? "CONSTRAINT_VIOLATION",
        message: result.message ?? "This item does not fit your restrictions.",
        conflicts: result.conflicts,
        diet: result.diet,
      });
    }
  }
  return { allowed: violations.length === 0, violations };
}

export function validateBudget(totalPaise: number, budgetLimitPaise: number | null): boolean {
  if (budgetLimitPaise === null) return true;
  return totalPaise <= budgetLimitPaise;
}

export function mergeAllergensForSearch(profileAllergens: string[], requestAllergens?: string[]): string[] {
  return normalizeAllergenList([...profileAllergens, ...(requestAllergens ?? [])]);
}

export function mergeDietForRequest(profileDiet: DietType, requestDiet?: DietType | null): DietType {
  return mergeDiets(profileDiet, requestDiet);
}

export function buildSafetySummary(
  profile: Pick<ProfileLike, "diet" | "allergens">,
  items: Array<{ dish: Pick<DishLike, "id" | "name" | "dietType" | "isJainFriendly" | "ingredients" | "allergens" | "mayContainAllergens"> }>,
  opts: { restaurantOpen: boolean; totalPaise: number; budgetLimitPaise: number | null },
) {
  const issues: string[] = [];
  const cartCheck = validateCartForUser(
    { diet: profile.diet, allergens: profile.allergens },
    items as Array<{ dish: DishLike }>,
  );
  const dietValid = !cartCheck.violations.some((v) => v.code === "DIET_CONSTRAINT_VIOLATION");
  const allergensValid = !cartCheck.violations.some((v) => v.code === "ALLERGEN_CONSTRAINT_VIOLATION");
  for (const v of cartCheck.violations) issues.push(v.message);
  if (!opts.restaurantOpen) issues.push("This restaurant is currently closed or unavailable.");
  const budgetValid = validateBudget(opts.totalPaise, opts.budgetLimitPaise);
  if (!budgetValid && opts.budgetLimitPaise !== null) {
    issues.push(
      `Total exceeds your budget of ₹${Math.round(opts.budgetLimitPaise / 100)}.`,
    );
  }
  return {
    dietValid,
    allergensValid,
    restaurantOpen: opts.restaurantOpen,
    budgetValid,
    issues,
  };
}

export function describeExcludedAllergens(allergens: string[]): string {
  return normalizeAllergenList(allergens).map((a) => `no ${allergenDisplayLabel(a)}`).join(", ");
}
