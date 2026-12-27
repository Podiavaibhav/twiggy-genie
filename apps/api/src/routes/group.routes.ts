import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  addGroupOrderItemBodySchema,
  createGroupOrderBodySchema,
  groupCheckoutBodySchema,
  groupConfirmBodySchema,
  groupOrderCodeSchema,
  removeGroupOrderItemBodySchema,
  updateGroupOrderItemBodySchema,
} from "@twiggy/contracts";
import {
  addGroupOrderItem,
  checkoutGroupOrder,
  confirmGroupOrder,
  createGroupOrder,
  getGroupOrderView,
  listGroupOrdersForHost,
  removeGroupOrderItem,
  updateGroupOrderItem,
} from "@twiggy/commerce";
import { ok } from "../lib/http";
import { authPreHandler, getAuth, requireAuth } from "../middleware/auth";

const codeParamsSchema = z.object({ code: groupOrderCodeSchema });
const itemParamsSchema = z.object({ code: groupOrderCodeSchema, itemId: z.string().trim().min(1).max(64) });

async function optionalUserId(request: FastifyRequest): Promise<string | undefined> {
  try {
    const auth = await requireAuth(request, { allowCookie: true });
    return auth.userId;
  } catch {
    return undefined;
  }
}

export async function registerGroupRoutes(app: FastifyInstance): Promise<void> {
  // Create a group order for one restaurant (host only).
  app.post("/api/group-orders", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const body = createGroupOrderBodySchema.parse(request.body);
    return ok(await createGroupOrder({ userId: auth.userId, restaurantId: body.restaurantId }));
  });

  // Host's recent group orders, for the Foodspace tab.
  app.get("/api/group-orders", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const groups = await listGroupOrdersForHost({ userId: auth.userId });
    return ok({ groups, count: groups.length });
  });

  // Public shared-link view. Includes restaurant + profile-safe menu.
  app.get(
    "/api/group-orders/:code",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (request) => {
      const { code } = codeParamsSchema.parse(request.params);
      const viewerUserId = await optionalUserId(request);
      return ok(await getGroupOrderView({ code, viewerUserId }));
    },
  );

  // Public: a friend adds a dish from the shared link.
  app.post(
    "/api/group-orders/:code/items",
    { config: { rateLimit: { max: 80, timeWindow: "1 minute" } } },
    async (request) => {
      const { code } = codeParamsSchema.parse(request.params);
      const body = addGroupOrderItemBodySchema.parse(request.body);
      return ok(
        await addGroupOrderItem({
          code,
          memberName: body.memberName,
          dishId: body.dishId,
          quantity: body.quantity,
        }),
      );
    },
  );

  app.patch(
    "/api/group-orders/:code/items/:itemId",
    { config: { rateLimit: { max: 80, timeWindow: "1 minute" } } },
    async (request) => {
      const { code, itemId } = itemParamsSchema.parse(request.params);
      const body = updateGroupOrderItemBodySchema.parse(request.body);
      return ok(
        await updateGroupOrderItem({
          code,
          itemId,
          memberName: body.memberName,
          quantity: body.quantity,
        }),
      );
    },
  );

  app.delete(
    "/api/group-orders/:code/items/:itemId",
    { config: { rateLimit: { max: 80, timeWindow: "1 minute" } } },
    async (request) => {
      const { code, itemId } = itemParamsSchema.parse(request.params);
      const body = removeGroupOrderItemBodySchema.parse(request.body);
      return ok(await removeGroupOrderItem({ code, itemId, memberName: body.memberName }));
    },
  );

  // Host checkout step 1: build the host cart from group items and preview.
  app.post(
    "/api/group-orders/:code/checkout",
    { preHandler: authPreHandler() },
    async (request) => {
      const auth = getAuth(request);
      const { code } = codeParamsSchema.parse(request.params);
      const body = groupCheckoutBodySchema.parse(request.body ?? {});
      return ok(
        await checkoutGroupOrder({
          userId: auth.userId,
          code,
          acknowledgeBudgetOverride: body.acknowledgeBudgetOverride,
        }),
      );
    },
  );

  // Host checkout step 2: place using the exact preview confirmation ID.
  app.post(
    "/api/group-orders/:code/confirm",
    { preHandler: authPreHandler() },
    async (request) => {
      const auth = getAuth(request);
      const { code } = codeParamsSchema.parse(request.params);
      const body = groupConfirmBodySchema.parse(request.body);
      return ok(
        await confirmGroupOrder({
          userId: auth.userId,
          code,
          confirmationId: body.confirmationId,
          highValueAcknowledged: body.highValueAcknowledged,
        }),
      );
    },
  );
}
