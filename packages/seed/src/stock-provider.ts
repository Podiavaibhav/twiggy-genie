import { rupeesToPaise } from "@twiggy/domain";
import { imageForCuisine } from "./images";
import type { DishSeed, RestaurantSeed, SeedProvider } from "./types";

/**
 * Deterministic fallback stock provider used when the official dataset
 * directory is not present (for example in isolated unit tests).
 */
export class StockSeedProvider implements SeedProvider {
  readonly name = "stock-demo-v1";

  async getRestaurants(): Promise<RestaurantSeed[]> {
    const fixtures: Array<[string, string, string, string, number, number, number]> = [
      ["S100", "Saffron House", "Bengaluru", "North Indian", 12.975, 77.605, 4.5],
      ["S101", "Green Tiffin", "Bengaluru", "South Indian", 12.962, 77.585, 4.3],
      ["S102", "Seoul Street", "Mumbai", "Chinese", 19.08, 72.88, 4.4],
      ["S103", "Little Napoli", "Delhi", "Healthy", 28.62, 77.22, 4.2],
    ];
    return fixtures.map(([id, name, city, cuisine, lat, lng, rating]) => ({
      id,
      externalId: id,
      name,
      slug: `${id.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      description: `${cuisine} favourites in ${city}, cooked fresh.`,
      cuisine: [cuisine],
      city,
      address: `Demo kitchen, ${city} (simulated location)`,
      latitude: lat,
      longitude: lng,
      rating,
      ratingCount: 0,
      priceTier: 2,
      status: "OPEN",
      openHours: "10:00-23:00",
      opensAt: "10:00",
      closesAt: "23:00",
      deliveryRadiusKm: 25,
      baseDeliveryFeePaise: 2900,
      minOrderPaise: 0,
      imageUrl: imageForCuisine(cuisine),
    }));
  }

  async getDishes(): Promise<DishSeed[]> {
    const rows: Array<[string, string, string, "veg" | "egg" | "nonveg", number, string[], number, boolean]> = [
      ["S100-D1", "S100", "Paneer Tikka Bowl", "veg", 3, ["dairy"], 249, false],
      ["S100-D2", "S100", "Cashew Curry", "veg", 2, ["tree_nut", "dairy"], 279, false],
      ["S101-D1", "S101", "Jain Dal Khichdi", "veg", 1, [], 199, true],
      ["S101-D2", "S101", "Peanut Noodle Bowl", "veg", 3, ["peanut", "soy"], 229, false],
      ["S102-D1", "S102", "Egg Fried Rice", "egg", 2, ["egg", "soy"], 219, false],
      ["S103-D1", "S103", "Mushroom Risotto", "veg", 1, ["dairy"], 329, false],
    ];
    return rows.map(([id, restaurantId, name, dietType, spice, allergens, price, jain]) => ({
      id,
      externalId: id,
      restaurantId,
      name,
      description: "",
      category: "Mains",
      cuisine: "Multi-cuisine",
      dietType,
      isJainFriendly: jain,
      spiceLevel: spice,
      allergens,
      mayContainAllergens: [],
      ingredients: [],
      pricePaise: rupeesToPaise(price),
      prepTimeMinutes: 15,
      rating: 4.2,
      isAvailable: true,
      imageUrl: imageForCuisine("North Indian"),
    }));
  }
}
