export {
  computeEta,
  isCancellable,
  nextOrderStatus,
  mergeDiets,
  isWithinOpenHours,
} from "@twiggy/domain";
export {
  normalizeAllergen,
  isDishAllowedForDiet,
  getDishAllergenConflicts,
  validateDishForUser,
  computeCartFingerprint,
  computeProfileFingerprint,
} from "../src/index";

export function computCartFingerprintForTest(value: string): string {
  return `${value}-other`;
}
