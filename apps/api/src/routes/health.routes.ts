import type { FastifyInstance } from "fastify";
import { checkDatabase } from "@twiggy/database";

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  const handler = async (_req: unknown, reply: { code: (n: number) => unknown }) => {
    const dbOk = await checkDatabase();
    const body = {
      data: {
        status: dbOk ? "ok" : "degraded",
        database: dbOk ? "up" : "down",
        service: "twiggy-api",
        time: new Date().toISOString(),
      },
      meta: {},
    };
    reply.code(dbOk ? 200 : 503);
    return body;
  };
  app.get("/health", handler);
  app.get("/api/health", handler);
}
