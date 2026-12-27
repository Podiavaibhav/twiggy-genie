import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import { AppError, isAppError } from "@twiggy/commerce";
import { getServerEnv } from "./env";
import { notFoundEnvelope } from "./lib/http";
import { registerHealthRoutes } from "./routes/health.routes";
import { registerAuthRoutes } from "./routes/auth.routes";
import { registerCommerceRoutes } from "./routes/commerce.routes";
import { registerCartRoutes } from "./routes/cart.routes";
import { registerOrderRoutes } from "./routes/orders.routes";
import { registerAgentRoutes } from "./routes/agent.routes";
import { registerGroupRoutes } from "./routes/group.routes";
import { registerVoiceRoutes } from "./routes/voice.routes";
import { registerMcpRoute } from "./mcp/route";

export interface BuildAppOptions {
  logger?: boolean;
}

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const env = getServerEnv();
  const enableLogger = opts.logger !== false;

  const app = Fastify({
    logger: enableLogger
      ? {
          level: env.logLevel,
          redact: {
            paths: [
              "req.headers.authorization",
              "req.headers.cookie",
              'res.headers["set-cookie"]',
            ],
            censor: "[redacted]",
          },
        }
      : false,
    genReqId: (req) => {
      const incoming = req.headers["x-request-id"];
      if (typeof incoming === "string" && incoming.length > 0 && incoming.length <= 100) {
        return incoming;
      }
      return randomUUID();
    },
    bodyLimit: 1024 * 1024, // 1 MiB
    trustProxy: env.nodeEnv === "production",
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });

  await app.register(cookie);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      const allowed = new Set([env.webUrl, "http://localhost:3000", "http://127.0.0.1:3000"]);
      cb(null, allowed.has(origin));
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
  });

  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => ({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please wait a moment and try again.",
      },
    }),
  });

  app.addHook("onResponse", async (request, reply) => {
    if (enableLogger) {
      request.log.info(
        {
          requestId: request.id,
          method: request.method,
          route: request.routeOptions?.url ?? request.url,
          statusCode: reply.statusCode,
          durationMs: Math.round(reply.elapsedTime),
          userId: request.auth?.userId,
        },
        "request completed",
      );
    }
  });

  app.setErrorHandler((err, request, reply) => {
    if (isAppError(err)) {
      return reply.code(err.statusCode).send(err.toEnvelope());
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: "INVALID_INPUT",
          message: "Request validation failed.",
          details: {
            issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
          },
        },
      });
    }
    const statusCode =
      typeof (err as { statusCode?: unknown }).statusCode === "number"
        ? (err as { statusCode: number }).statusCode
        : 500;
    if (statusCode === 429) {
      return reply.code(429).send({
        error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a moment and try again." },
      });
    }
    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: { code: "INVALID_INPUT", message: (err as Error).message || "Bad request." },
      });
    }
    request.log.error({ err: (err as Error).message }, "unhandled error");
    return reply.code(500).send({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong while processing your request." },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send(notFoundEnvelope());
  });

  await registerHealthRoutes(app);
  await registerAuthRoutes(app);
  await registerCommerceRoutes(app);
  await registerCartRoutes(app);
  await registerOrderRoutes(app);
  await registerAgentRoutes(app);
  await registerGroupRoutes(app);
  await registerVoiceRoutes(app);
  await registerMcpRoute(app);

  return app;
}

export { AppError };
