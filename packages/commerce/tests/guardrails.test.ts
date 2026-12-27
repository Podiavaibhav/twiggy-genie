import { describe, expect, it } from "vitest";
import {
  computeEta,
  computCartFingerprintForTest,
  isCancellable,
  nextOrderStatus,
  normalizeAllergen,
  isDishAllowedForDiet,
  getDishAllergenConflicts,
  validateDishForUser,
  computeCartFingerprint,
  computeProfileFingerprint,
  mergeDiets,
  isWithinOpenHours,
} from "./helpers";

describe("allergen normalization", () => {
  it("canonicalizes common variants without merging unrelated categories", () => {
    expect(normalizeAllergen("Peanuts")).toBe("peanut");
    expect(normalizeAllergen("groundnut")).toBe("peanut");
    expect(normalizeAllergen("milk")).toBe("dairy");
    expect(normalizeAllergen("lactose")).toBe("dairy");
    expect(normalizeAllergen("tree nuts")).toBe("tree_nut");
    expect(normalizeAllergen("almond")).toBe("tree_nut");
    expect(normalizeAllergen("soya")).toBe("soy");
    expect(normalizeAllergen("eggs")).toBe("egg");
    expect(normalizeAllergen("prawns")).toBe("shellfish");
    expect(normalizeAllergen("wheat")).toBe("gluten");
    expect(normalizeAllergen("sesame")).toBe("sesame");
    expect(normalizeAllergen("peanut")).not.toBe(normalizeAllergen("tree_nut"));
  });
});

describe("diet rules", () => {
  const veg = { dietType: "veg", isJainFriendly: false, ingredients: [] as string[] };
  const jainVeg = { dietType: "veg", isJainFriendly: true, ingredients: [] as string[] };
  const egg = { dietType: "egg", isJainFriendly: false, ingredients: [] as string[] };
  const nonveg = { dietType: "nonveg", isJainFriendly: false, ingredients: [] as string[] };

  it("veg allows only veg", () => {
    expect(isDishAllowedForDiet("veg", veg).allowed).toBe(true);
    expect(isDishAllowedForDiet("veg", egg).allowed).toBe(false);
    expect(isDishAllowedForDiet("veg", nonveg).allowed).toBe(false);
  });

  it("jain requires explicit jain_friendly and veg", () => {
    expect(isDishAllowedForDiet("jain", jainVeg).allowed).toBe(true);
    expect(isDishAllowedForDiet("jain", veg).allowed).toBe(false);
    expect(isDishAllowedForDiet("jain", egg).allowed).toBe(false);
    expect(isDishAllowedForDiet("jain", nonveg).allowed).toBe(false);
    expect(
      isDishAllowedForDiet("jain", { dietType: "veg", isJainFriendly: true, ingredients: ["onion"] })
        .allowed,
    ).toBe(false);
  });

  it("eggetarian allows veg and egg but not nonveg", () => {
    expect(isDishAllowedForDiet("eggetarian", veg).allowed).toBe(true);
    expect(isDishAllowedForDiet("eggetarian", egg).allowed).toBe(true);
    expect(isDishAllowedForDiet("eggetarian", nonveg).allowed).toBe(false);
  });

  it("nonveg allows all classified diets", () => {
    expect(isDishAllowedForDiet("nonveg", veg).allowed).toBe(true);
    expect(isDishAllowedForDiet("nonveg", egg).allowed).toBe(true);
    expect(isDishAllowedForDiet("nonveg", nonveg).allowed).toBe(true);
  });

  it("unknown classification is never assumed vegetarian", () => {
    expect(isDishAllowedForDiet("veg", { dietType: "unknown", isJainFriendly: false }).allowed).toBe(false);
    expect(isDishAllowedForDiet("jain", { dietType: "unknown", isJainFriendly: true }).allowed).toBe(false);
  });

  it("merging current request with profile takes the stricter diet", () => {
    expect(mergeDiets("nonveg", "veg")).toBe("veg");
    expect(mergeDiets("veg", "nonveg")).toBe("veg");
    expect(mergeDiets("jain", "veg")).toBe("jain");
    expect(mergeDiets("eggetarian", "veg")).toBe("veg");
    expect(mergeDiets("veg", "jain")).toBe("jain");
  });
});

describe("allergen conflict detection", () => {
  it("detects direct and may-contain conflicts", () => {
    const direct = getDishAllergenConflicts(["peanuts"], {
      allergens: ["peanut"],
      mayContainAllergens: [],
      ingredients: [],
    });
    expect(direct).toEqual([{ userAllergen: "peanut", dishField: "allergens", matchedAllergen: "peanut" }]);

    const may = getDishAllergenConflicts(["peanut"], {
      allergens: [],
      mayContainAllergens: ["peanut"],
      ingredients: [],
    });
    expect(may[0]?.dishField).toBe("may_contain_allergens");
  });

  it("does not flag unrelated allergens", () => {
    expect(
      getDishAllergenConflicts(["peanut"], { allergens: ["dairy"], mayContainAllergens: [], ingredients: [] }),
    ).toEqual([]);
  });

  it("validateDishForUser prioritizes allergen conflicts", () => {
    const result = validateDishForUser(
      { diet: "veg", allergens: ["peanut"] },
      {
        id: "D1",
        name: "Peanut Bowl",
        dietType: "nonveg",
        isJainFriendly: false,
        ingredients: [],
        allergens: ["peanut"],
        mayContainAllergens: [],
      },
    );
    expect(result.allowed).toBe(false);
    expect(result.code).toBe("ALLERGEN_CONSTRAINT_VIOLATION");
  });
});

describe("ETA", () => {
  it("uses prep time plus ceil(distance / 20 km/h * 60)", () => {
    const eta = computeEta({
      prepMinutes: 12,
      from: { latitude: 12.9716, longitude: 77.5946 },
      to: { latitude: 13.04221, longitude: 77.61355 },
      travelSpeedKmh: 20,
    });
    expect(eta.travelMinutes).toBe(Math.ceil((eta.distanceKm / 20) * 60));
    expect(eta.etaMinutes).toBe(12 + eta.travelMinutes);
    expect(eta.dispatchBufferMinutes).toBe(0);
  });

  it("is deterministic for the same coordinates", () => {
    const input = {
      prepMinutes: 10,
      from: { latitude: 12.9, longitude: 77.5 },
      to: { latitude: 12.98, longitude: 77.6 },
    };
    expect(computeEta(input)).toEqual(computeEta(input));
  });

  it("marks missing coordinates as an estimate with a deterministic fallback", () => {
    const eta = computeEta({ prepMinutes: 10, from: { latitude: 12.9, longitude: 77.5 }, to: null });
    expect(eta.isEstimate).toBe(true);
    expect(eta.etaMinutes).toBe(10 + Math.ceil((3 / 20) * 60));
  });
});

describe("fingerprints", () => {
  it("cart fingerprint is independent of item ordering", () => {
    const a = computeCartFingerprint({
      restaurantId: "R001",
      items: [
        { dishId: "D2", quantity: 1, unitPricePaise: 20000 },
        { dishId: "D1", quantity: 2, unitPricePaise: 10000 },
      ],
      subtotalPaise: 40000,
      deliveryFeePaise: 2900,
      taxPaise: 0,
      totalPaise: 42900,
    });
    const b = computeCartFingerprint({
      restaurantId: "R001",
      items: [
        { dishId: "D1", quantity: 2, unitPricePaise: 10000 },
        { dishId: "D2", quantity: 1, unitPricePaise: 20000 },
      ],
      subtotalPaise: 40000,
      deliveryFeePaise: 2900,
      taxPaise: 0,
      totalPaise: 42900,
    });
    expect(a).toBe(b);
    expect(a).not.toBe(computCartFingerprintForTest(a));
  });

  it("profile fingerprint is sensitive to diet/allergens/budget/address", () => {
    const base = {
      diet: "veg",
      allergens: ["peanut"],
      defaultBudgetPaise: 50000,
      city: "Bengaluru",
      addressLine: "Demo address, Bengaluru",
      latitude: 12.97,
      longitude: 77.59,
    };
    expect(computeProfileFingerprint(base)).toBe(computeProfileFingerprint({ ...base }));
    expect(computeProfileFingerprint(base)).not.toBe(computeProfileFingerprint({ ...base, diet: "jain" }));
    expect(computeProfileFingerprint(base)).not.toBe(
      computeProfileFingerprint({ ...base, allergens: ["peanut", "dairy"] }),
    );
    expect(computeProfileFingerprint(base)).not.toBe(
      computeProfileFingerprint({ ...base, defaultBudgetPaise: 60000 }),
    );
  });
});

describe("order lifecycle", () => {
  it("follows the persisted state machine and does not advance past DELIVERED or from CANCELLED", () => {
    expect(nextOrderStatus("PLACED")).toBe("ACCEPTED");
    expect(nextOrderStatus("ACCEPTED")).toBe("PREPARING");
    expect(nextOrderStatus("PREPARING")).toBe("OUT_FOR_DELIVERY");
    expect(nextOrderStatus("OUT_FOR_DELIVERY")).toBe("DELIVERED");
    expect(nextOrderStatus("DELIVERED")).toBeNull();
    expect(nextOrderStatus("CANCELLED")).toBeNull();
  });

  it("allows cancellation only in PLACED or ACCEPTED", () => {
    expect(isCancellable("PLACED")).toBe(true);
    expect(isCancellable("ACCEPTED")).toBe(true);
    expect(isCancellable("PREPARING")).toBe(false);
    expect(isCancellable("OUT_FOR_DELIVERY")).toBe(false);
    expect(isCancellable("DELIVERED")).toBe(false);
    expect(isCancellable("CANCELLED")).toBe(false);
  });
});

describe("open hours parsing helpers", () => {
  it("handles same-day and cross-midnight windows", () => {
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-25T06:00:00Z"))).toBe(true); // 11:30 IST
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-25T20:00:00Z"))).toBe(false); // 01:30 IST
    expect(isWithinOpenHours("18:00-02:00", new Date("2026-12-25T20:00:00Z"))).toBe(true); // 01:30 IST
    expect(isWithinOpenHours("18:00-02:00", new Date("2026-12-25T10:00:00Z"))).toBe(false); // 15:30 IST
  });
});
