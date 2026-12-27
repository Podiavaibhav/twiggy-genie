import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  listOrdersQuerySchema,
  orderIdParamSchema,
  placeOrderInputSchema,
  restPreviewOrderInputSchema,
} from "@twiggy/contracts";
import {
  cancelOrder,
  getOrder,
  listOrders,
  placeOrder,
  previewOrder,
  subscribeOrderEvents,
} from "@twiggy/commerce";
import { ok } from "../lib/http";
import { authPreHandler, getAuth } from "../middleware/auth";

const cancelBodySchema = z
  .object({ reason: z.string().trim().max(300).optional() })
  .strict()
  .default({});

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/orders/preview", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const input = restPreviewOrderInputSchema.parse(request.body ?? {});
    const preview = await previewOrder(auth.userId, input);
    return ok(preview);
  });

  app.post(
    "/api/orders/place",
    {
      preHandler: authPreHandler(),
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request) => {
      const auth = getAuth(request);
      const input = placeOrderInputSchema.parse(request.body);
      const order = await placeOrder(auth.userId, input);
      return ok(order);
    },
  );

  app.get("/api/orders", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const q = listOrdersQuerySchema.parse(request.query ?? {});
    const orders = await listOrders(auth.userId, { status: q.status, limit: q.limit });
    return ok({ orders, count: orders.length });
  });

  app.get("/api/orders/:orderId", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { orderId } = orderIdParamSchema.parse(request.params);
    return ok(await getOrder(auth.userId, orderId));
  });

  app.post("/api/orders/:orderId/cancel", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { orderId } = orderIdParamSchema.parse(request.params);
    const body = cancelBodySchema.parse(request.body ?? {});
    return ok(await cancelOrder(auth.userId, { orderId, reason: body.reason }));
  });

  app.get("/api/orders/:orderId/events", { preHandler: authPreHandler() }, async (request, reply) => {
    const auth = getAuth(request);
    const { orderId } = orderIdParamSchema.parse(request.params);
    // Ownership check before opening the stream (404 for unknown/other users).
    const initial = await getOrder(auth.userId, orderId);

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: order\ndata: ${JSON.stringify(initial)}\n\n`);

    let closed = false;
    const sendCurrent = async () => {
      if (closed) return;
      try {
        const current = await getOrder(auth.userId, initial.orderId);
        res.write(`event: order\ndata: ${JSON.stringify(current)}\n\n`);
      } catch {
        // Ignore transient send errors; the client will reconnect and refetch.
      }
    };
    const unsubscribe = subscribeOrderEvents(initial.orderId, () => {
      void sendCurrent();
    });
    const heartbeat = setInterval(() => {
      if (closed) return;
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 15000);
    if (typeof heartbeat.unref === "function") heartbeat.unref();

    request.raw.on("close", () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });
}
