import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { chatRequestSchema } from "@twiggy/contracts";
import { listSessionMessages, runAgentChat } from "@twiggy/agent";
import { getMomentContext, getUserMemory } from "@twiggy/commerce";
import { ok } from "../lib/http";
import { authPreHandler, getAuth } from "../middleware/auth";

const sessionParamSchema = z.object({ sessionKey: z.string().trim().min(1).max(100) });

export async function registerAgentRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/agent/moment", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    return ok(await getMomentContext(auth.userId));
  });

  app.get("/api/agent/memory", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    return ok(await getUserMemory(auth.userId));
  });

  app.get("/api/agent/sessions/:sessionKey", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const { sessionKey } = sessionParamSchema.parse(request.params);
    const session = await listSessionMessages(auth.userId, sessionKey);
    if (!session) return ok({ sessionId: sessionKey, state: null, messages: [] });
    return ok(session);
  });

  app.post(
    "/api/agent/chat",
    {
      preHandler: authPreHandler(),
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const auth = getAuth(request);
      const input = chatRequestSchema.parse(request.body);
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      try {
        for await (const event of runAgentChat({
          userId: auth.userId,
          sessionId: input.sessionId,
          message: input.message,
          engine: input.engine,
        })) {
          res.write(`${JSON.stringify(event)}\n`);
        }
      } catch (err) {
        request.log.error({ err: err instanceof Error ? err.message : String(err) }, "agent chat failed");
        res.write(
          `${JSON.stringify({
            type: "error",
            code: "INTERNAL_ERROR",
            message: "The assistant request failed. Your cart is safe.",
          })}\n`,
        );
      } finally {
        res.end();
      }
    },
  );
}
