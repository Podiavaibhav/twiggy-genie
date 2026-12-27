import type { FastifyInstance } from "fastify";
import {
  evalTokenRequestSchema,
  loginSchema,
  profileUpdateSchema,
  signupSchema,
} from "@twiggy/contracts";
import {
  createEvalToken,
  getCommerceConfig,
  getMe,
  getMyProfile,
  login,
  signup,
  updateProfile,
} from "@twiggy/commerce";
import { getServerEnv } from "../env";
import { clearSessionCookie, ok, setSessionCookie } from "../lib/http";
import { authPreHandler, getAuth } from "../middleware/auth";

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  const env = getServerEnv();

  app.post(
    "/api/auth/signup",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = signupSchema.parse(request.body);
      const result = await signup(input);
      setSessionCookie(reply, result.token, {
        secure: env.nodeEnv === "production",
        maxAgeSeconds: env.accessTokenTtlSeconds,
      });
      return ok(result);
    },
  );

  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = loginSchema.parse(request.body);
      const result = await login(input);
      setSessionCookie(reply, result.token, {
        secure: env.nodeEnv === "production",
        maxAgeSeconds: env.accessTokenTtlSeconds,
      });
      return ok(result);
    },
  );

  app.post("/api/auth/logout", async (_request, reply) => {
    clearSessionCookie(reply, env.nodeEnv === "production");
    return ok({ success: true });
  });

  app.get("/api/auth/me", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    return ok(await getMe(auth.userId));
  });

  app.get("/api/profile", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    return ok(await getMyProfile(auth.userId));
  });

  app.patch("/api/profile", { preHandler: authPreHandler() }, async (request) => {
    const auth = getAuth(request);
    const input = profileUpdateSchema.parse(request.body);
    return ok(await updateProfile(auth.userId, input));
  });

  /**
   * Exact evaluation token contract: POST /api/eval/token
   * Returns ONLY { token }. Each call creates a brand-new EVAL user.
   */
  app.post(
    "/api/eval/token",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const cfg = getCommerceConfig();
      if (!cfg.demoMode && !cfg.evalTokenEnabled) {
        return reply.code(404).send({
          error: { code: "NOT_FOUND", message: "Evaluation token endpoint is disabled." },
        });
      }
      const input = evalTokenRequestSchema.parse(request.body);
      const result = await createEvalToken(input);
      return reply.send({ token: result.token });
    },
  );
}
