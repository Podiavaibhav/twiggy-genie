import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { addToCartInputSchema, itemIdParamSchema } from "@twiggy/contracts";
import {
  addToCart,
  clearCart,
  getCartView,
  removeCartItem,
  updateCartItem,
} from "@twiggy/commerce";
import { ok } from "../lib/http";
import { authPreHandler, getAuth } from "../middleware/auth";

const addItemBodySchema = addToCartInputSchema.extend({
  quantity: z.number().int().min(1).max(20).default(1),
});
const updateItemBodySchema = z.object({
  quantity: z.number().int().min(1).max(20),
});

export async function registerCartRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/cart", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    return ok(await getCartView(auth.userId));
  });

  app.post("/api/cart/items", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const input = addItemBodySchema.parse(request.body);
    const cart = await addToCart({ userId: auth.userId, input });
    return ok(cart);
  });

  app.patch("/api/cart/items/:itemId", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { itemId } = itemIdParamSchema.parse(request.params);
    const { quantity } = updateItemBodySchema.parse(request.body);
    return ok(await updateCartItem({ userId: auth.userId, itemId, quantity }));
  });

  app.delete("/api/cart/items/:itemId", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { itemId } = itemIdParamSchema.parse(request.params);
    return ok(await removeCartItem({ userId: auth.userId, itemId }));
  });

  app.delete("/api/cart", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    return ok(await clearCart(auth.userId));
  });
}
