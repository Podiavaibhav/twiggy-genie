import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { getPrisma, type Prisma } from "@twiggy/database";
import { OfficialDatasetProvider } from "./official-provider";
import { StockSeedProvider } from "./stock-provider";
import type { SeedProvider, SeedReport } from "./types";

export async function runSeed(opts: {
  datasetDir?: string;
  provider?: SeedProvider;
} = {}): Promise<SeedReport> {
  let provider = opts.provider;
  if (!provider) {
    const dir = opts.datasetDir;
    if (dir && existsSync(resolve(dir, "restaurants.json")) && existsSync(resolve(dir, "dishes.json"))) {
      provider = new OfficialDatasetProvider(resolve(dir));
    } else {
      provider = new StockSeedProvider();
    }
  }

  const restaurants = await provider.getRestaurants();
  const dishes = await provider.getDishes();
  const restaurantIds = new Set(restaurants.map((r) => r.id));
  const missing = dishes.filter((d) => !restaurantIds.has(d.restaurantId));
  if (missing.length > 0) {
    throw new Error(`Seed aborted: ${missing.length} dishes reference missing restaurants`);
  }

  const prisma = getPrisma();

  for (const r of restaurants) {
    const data = {
      externalId: r.externalId,
      name: r.name,
      slug: r.slug,
      description: r.description,
      cuisine: r.cuisine,
      city: r.city,
      address: r.address,
      latitude: r.latitude,
      longitude: r.longitude,
      rating: r.rating,
      ratingCount: r.ratingCount,
      priceTier: r.priceTier,
      status: r.status,
      opensAt: r.opensAt,
      closesAt: r.closesAt,
      openHours: r.openHours,
      deliveryRadiusKm: r.deliveryRadiusKm,
      baseDeliveryFeePaise: r.baseDeliveryFeePaise,
      minOrderPaise: r.minOrderPaise,
      imageUrl: r.imageUrl,
    };
    await prisma.restaurant.upsert({
      where: { id: r.id },
      create: { id: r.id, ...data },
      update: data,
    });
  }

  const chunkSize = 150;
  for (let i = 0; i < dishes.length; i += chunkSize) {
    const chunk = dishes.slice(i, i + chunkSize);
    await prisma.$transaction(
      async (tx) => {
        for (const d of chunk) {
          const data = {
            externalId: d.externalId,
            restaurantId: d.restaurantId,
            name: d.name,
            description: d.description,
            category: d.category,
            cuisine: d.cuisine,
            dietType: d.dietType,
            isJainFriendly: d.isJainFriendly,
            spiceLevel: d.spiceLevel,
            allergens: d.allergens,
            mayContainAllergens: d.mayContainAllergens,
            ingredients: d.ingredients,
            pricePaise: d.pricePaise,
            prepTimeMinutes: d.prepTimeMinutes,
            rating: d.rating,
            isAvailable: d.isAvailable,
            imageUrl: d.imageUrl,
            sourceMetadata: (d.sourceMetadata ?? undefined) as Prisma.InputJsonValue | undefined,
          };
          await tx.dish.upsert({
            where: { id: d.id },
            create: { id: d.id, ...data },
            update: data,
          });
        }
      },
      { timeout: 60_000 },
    );
  }

  const [restaurantCount, dishCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
  ]);
  return { provider: provider.name, restaurants: restaurantCount, dishes: dishCount };
}
