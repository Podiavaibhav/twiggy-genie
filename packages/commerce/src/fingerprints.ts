import { createHash } from "node:crypto";
import type { DietType } from "@twiggy/domain";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

export interface CartFingerprintInput {
  restaurantId: string;
  items: Array<{ dishId: string; quantity: number; unitPricePaise: number }>;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
}

export function computeCartFingerprint(input: CartFingerprintInput): string {
  const items = [...input.items]
    .map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
    }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));
  return sha256Hex(
    stableStringify({
      restaurantId: input.restaurantId,
      items,
      subtotalPaise: input.subtotalPaise,
      deliveryFeePaise: input.deliveryFeePaise,
      taxPaise: input.taxPaise,
      totalPaise: input.totalPaise,
    }),
  );
}

export interface ProfileFingerprintInput {
  diet: DietType | string;
  allergens: string[];
  defaultBudgetPaise: number;
  city: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
}

export function computeProfileFingerprint(input: ProfileFingerprintInput): string {
  const allergens = [...input.allergens].map((a) => a.trim().toLowerCase()).sort();
  return sha256Hex(
    stableStringify({
      diet: input.diet,
      allergens,
      defaultBudgetPaise: input.defaultBudgetPaise,
      city: input.city.trim().toLowerCase(),
      addressLine: input.addressLine.trim().toLowerCase(),
      latitude: input.latitude,
      longitude: input.longitude,
    }),
  );
}
