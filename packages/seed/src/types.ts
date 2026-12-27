import type { DishDietType, RestaurantStatus } from "@twiggy/domain";

export interface RestaurantSeed {
  id: string;
  externalId: string | null;
  name: string;
  slug: string;
  description: string;
  cuisine: string[];
  city: string;
  address: string;
  latitude: number;
  longitude: number;
  rating: number;
  ratingCount: number;
  priceTier: number;
  status: RestaurantStatus;
  openHours: string | null;
  opensAt: string | null;
  closesAt: string | null;
  deliveryRadiusKm: number;
  baseDeliveryFeePaise: number;
  minOrderPaise: number;
  imageUrl: string;
  sourceMetadata?: Record<string, unknown>;
}

export interface DishSeed {
  id: string;
  externalId: string | null;
  restaurantId: string;
  name: string;
  description: string;
  category: string;
  cuisine: string;
  dietType: DishDietType;
  isJainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  mayContainAllergens: string[];
  ingredients: string[];
  pricePaise: number;
  prepTimeMinutes: number;
  rating: number;
  isAvailable: boolean;
  imageUrl: string;
  sourceMetadata?: Record<string, unknown>;
}

export interface SeedProvider {
  name: string;
  getRestaurants(): Promise<RestaurantSeed[]>;
  getDishes(): Promise<DishSeed[]>;
}

export interface SeedReport {
  provider: string;
  restaurants: number;
  dishes: number;
}
