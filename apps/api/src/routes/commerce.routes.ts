import type { FastifyInstance } from "fastify";
import {
  commerceSearchSchema,
  dishIdParamSchema,
  getMenuInputSchema,
  restaurantIdParamSchema,
  restaurantListQuerySchema,
} from "@twiggy/contracts";
import {
  AppError,
  getDishDetail,
  getFeaturedRestaurants,
  getMenu,
  getRestaurantDetail,
  getCommerceConfig,
  searchRestaurants,
} from "@twiggy/commerce";
import { ok, parseBoolean, parseCsv } from "../lib/http";
import { authPreHandler, getAuth } from "../middleware/auth";

export async function registerCommerceRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/commerce/search", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const input = commerceSearchSchema.parse(request.body ?? {});
    const result = await searchRestaurants({ userId: auth.userId, input });
    return ok(result);
  });

  app.get("/api/restaurants", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const q = restaurantListQuerySchema.parse(request.query ?? {});
    const result = await searchRestaurants({
      userId: auth.userId,
      input: {
        city: q.city,
        query: q.query,
        cuisine: q.cuisine === undefined ? undefined : Array.isArray(q.cuisine) ? q.cuisine : q.cuisine.split(",").map((s) => s.trim()).filter(Boolean),
        diet: q.diet,
        excludeAllergens: parseCsv(q.allergens),
        maxPrice: q.maxPrice,
        minRating: q.minRating,
        maxEtaMinutes: q.maxEta,
        openNow: q.openNow,
        limit: q.limit,
      },
      sort: q.sort,
    });
    return ok(result);
  });

  app.get("/api/restaurants/:restaurantId", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { restaurantId } = restaurantIdParamSchema.parse(request.params);
    return ok(await getRestaurantDetail({ userId: auth.userId, restaurantId }));
  });

  app.get("/api/restaurants/:restaurantId/menu", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { restaurantId } = restaurantIdParamSchema.parse(request.params);
    const q = (request.query ?? {}) as Record<string, unknown>;
    const input = getMenuInputSchema.parse({
      restaurantId,
      category: typeof q.category === "string" && q.category ? q.category : undefined,
      diet: typeof q.diet === "string" && q.diet ? q.diet : undefined,
      excludeAllergens: parseCsv(q.excludeAllergens ?? q.allergens),
      includeUnavailable: parseBoolean(q.includeUnavailable),
    });
    return ok(await getMenu({ userId: auth.userId, input }));
  });

  app.get("/api/dishes/:dishId", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { dishId } = dishIdParamSchema.parse(request.params);
    return ok(await getDishDetail({ userId: auth.userId, dishId }));
  });

  // Public editorial content for the landing page (open restaurants only, no user data).
  app.get("/api/featured", async () => ok(await getFeaturedRestaurants(6)));

  app.get("/api/meta", async () => {
    const cfg = getCommerceConfig();
    return ok({
      demoMode: cfg.demoMode,
      evalTokenEnabled: cfg.evalTokenEnabled,
      highValueThreshold: Math.round(cfg.highValueThresholdPaise / 100),
      confirmationTtlSeconds: cfg.confirmationTtlSeconds,
    });
  });

  // Ensure unknown config issues surface with useful messages.
  if (!getCommerceConfig) throw new AppError("INTERNAL_ERROR", "Commerce configuration unavailable.");
}
