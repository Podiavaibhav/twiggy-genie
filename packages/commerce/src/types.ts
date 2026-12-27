import type { DietType } from "@twiggy/domain";

/** Minimal dish shape accepted by pure guardrails (works with Prisma Dish rows). */
export interface DishLike {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  cuisine?: string | null;
  dietType: string;
  isJainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  mayContainAllergens: string[];
  ingredients?: string[];
  pricePaise: number;
  prepTimeMinutes: number;
  rating: number;
  isAvailable: boolean;
  imageUrl?: string | null;
  restaurantId?: string;
}

export interface RestaurantLike {
  id: string;
  name: string;
  city: string;
  latitude: number;
  longitude: number;
  status: string;
  openHours?: string | null;
  deliveryRadiusKm: number;
  baseDeliveryFeePaise: number;
  minOrderPaise?: number;
  cuisine?: string[];
  rating?: number;
  priceTier?: number;
  description?: string;
  imageUrl?: string | null;
  address?: string | null;
}

export interface ProfileLike {
  userId: string;
  city: string;
  addressLine: string;
  landmark?: string | null;
  postalCode?: string | null;
  latitude: number | null;
  longitude: number | null;
  diet: DietType;
  allergens: string[];
  defaultBudgetPaise: number;
  preferredSpiceLevel?: number | null;
}

export interface SafetyContext {
  diet: DietType;
  allergens: string[];
}
