/**
 * Deterministic allergen normalization and conflict detection.
 * Canonical names match the Twiggy dataset: peanut, tree_nut, dairy, gluten,
 * soy, egg, shellfish, sesame (plus fish/mustard and unknown labels preserved).
 */

export const CANONICAL_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "sesame",
  "fish",
  "mustard",
] as const;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  "ground nut": "peanut",
  "ground nuts": "peanut",
  moongphali: "peanut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  hazelnut: "tree_nut",
  hazelnuts: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  ghee: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  shrimps: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  sesame: "sesame",
  til: "sesame",
  "sesame seed": "sesame",
  "sesame seeds": "sesame",
  fish: "fish",
  mustard: "mustard",
};

const ALLERGEN_DISPLAY: Record<string, string> = {
  peanut: "peanuts",
  tree_nut: "tree nuts",
  dairy: "dairy",
  gluten: "gluten",
  soy: "soy",
  egg: "egg",
  shellfish: "shellfish",
  sesame: "sesame",
  fish: "fish",
  mustard: "mustard",
};

const TEXT_SIGNALS: Record<string, RegExp> = {
  peanut: /\b(peanuts?|groundnuts?|moongphali)\b/i,
  tree_nut: /\b(almonds?|cashews?|walnuts?|pistachios?|hazelnuts?|tree\s*nuts?)\b/i,
  dairy: /\b(milk|dairy|cheese|butter|ghee|paneer|curd|yogurt|lactose)\b/i,
  gluten: /\b(wheat|gluten|maida|flour|bread|pasta)\b/i,
  soy: /\b(soy|soya|soybean|tofu)\b/i,
  egg: /\b(eggs?|omelette|mayonnaise)\b/i,
  shellfish: /\b(prawns?|shrimps?|crab|lobster|shellfish)\b/i,
  sesame: /\b(sesame|til)\b/i,
  fish: /\b(fish|salmon|tuna|mackerel)\b/i,
  mustard: /\b(mustard|rai|sarson)\b/i,
};

export function normalizeAllergen(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const alias = ALLERGEN_ALIASES[cleaned];
  if (alias) return alias;
  const underscored = cleaned.replace(/[\s-]+/g, "_");
  return ALLERGEN_ALIASES[underscored] ?? underscored;
}

export function normalizeAllergenList(values: string[] | null | undefined): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.map(normalizeAllergen).filter((v) => v.length > 0)));
}

export function allergenDisplayLabel(allergen: string): string {
  const canonical = normalizeAllergen(allergen);
  return ALLERGEN_DISPLAY[canonical] ?? canonical.replace(/_/g, " ");
}

export interface AllergenConflict {
  userAllergen: string;
  dishField: "allergens" | "may_contain_allergens" | "ingredients";
  matchedAllergen: string;
}

export interface DishAllergenInput {
  allergens: string[] | null | undefined;
  mayContainAllergens: string[] | null | undefined;
  ingredients?: string[] | null;
}

export function getDishAllergenConflicts(
  userAllergens: string[],
  dish: DishAllergenInput,
): AllergenConflict[] {
  const conflicts: AllergenConflict[] = [];
  const wanted = normalizeAllergenList(userAllergens);
  if (wanted.length === 0) return conflicts;

  // A missing allergen field is treated as unknown, not safe.
  const dishAllergens = Array.isArray(dish.allergens) ? normalizeAllergenList(dish.allergens) : null;
  const mayContain = Array.isArray(dish.mayContainAllergens)
    ? normalizeAllergenList(dish.mayContainAllergens)
    : null;
  const ingredientText = Array.isArray(dish.ingredients)
    ? dish.ingredients.join(" ")
    : "";

  for (const userAllergen of wanted) {
    if (dishAllergens === null) {
      conflicts.push({ userAllergen, dishField: "allergens", matchedAllergen: userAllergen });
      continue;
    }
    if (dishAllergens.includes(userAllergen)) {
      conflicts.push({ userAllergen, dishField: "allergens", matchedAllergen: userAllergen });
      continue;
    }
    if (mayContain !== null && mayContain.includes(userAllergen)) {
      conflicts.push({
        userAllergen,
        dishField: "may_contain_allergens",
        matchedAllergen: userAllergen,
      });
      continue;
    }
    const signal = TEXT_SIGNALS[userAllergen];
    if (signal && ingredientText && signal.test(ingredientText)) {
      conflicts.push({ userAllergen, dishField: "ingredients", matchedAllergen: userAllergen });
    }
  }
  return conflicts;
}

export function allergenConflictMessage(conflicts: AllergenConflict[]): string {
  const first = conflicts[0];
  if (!first) return "";
  const label = allergenDisplayLabel(first.userAllergen);
  if (first.dishField === "may_contain_allergens") {
    return `This dish cannot be ordered because it may contain ${label}.`;
  }
  if (first.dishField === "ingredients") {
    return `This dish cannot be ordered because its ingredients indicate ${label}.`;
  }
  return `This dish cannot be ordered because it contains ${label}.`;
}
