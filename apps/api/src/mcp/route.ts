import type { FastifyInstance } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AppError, authenticateToken } from "@twiggy/commerce";
import { extractBearerToken } from "../middleware/auth";
import { buildMcpServer } from "./tools";

/**
 * Remote MCP endpoint using Streamable HTTP in stateless mode.
 * Every request must carry a valid user bearer token; each request gets a
 * fresh McpServer bound to the authenticated user. No session is shared.
 */
export async function registerMcpRoute(app: FastifyInstance): Promise<void> {
  app.all("/mcp", async (request, reply) => {
    reply.hijack();
    const res = reply.raw;

    const writeJson = (status: number, body: unknown, extraHeaders: Record<string, string> = {}) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        ...extraHeaders,
      });
      res.end(JSON.stringify(body));
    };

    try {
      const token = extractBearerToken(request.headers.authorization);
      if (!token) {
        writeJson(
          401,
          { error: { code: "UNAUTHENTICATED", message: "Bearer token required. Use Authorization: Bearer <token>." } },
          { "WWW-Authenticate": 'Bearer realm="twiggy-genie"' },
        );
        return;
      }

      let auth;
      try {
        auth = await authenticateToken(token);
      } catch {
        writeJson(
          401,
          { error: { code: "UNAUTHENTICATED", message: "Invalid or expired bearer token." } },
          { "WWW-Authenticate": 'Bearer realm="twiggy-genie", error="invalid_token"' },
        );
        return;
      }

      if (request.method !== "POST") {
        writeJson(
          405,
          { error: { code: "METHOD_NOT_ALLOWED", message: "This stateless MCP endpoint accepts POST requests." } },
          { Allow: "POST" },
        );
        return;
      }

      const server = buildMcpServer(auth.userId);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: false,
      });

      res.on("close", () => {
        void transport.close().catch(() => undefined);
        void server.close().catch(() => undefined);
      });

      await server.connect(transport);
      await transport.handleRequest(request.raw, res, request.body);
    } catch (err) {
      if (!res.headersSent) {
        if (err instanceof AppError && err.code === "UNAUTHENTICATED") {
          writeJson(401, err.toEnvelope(), { "WWW-Authenticate": 'Bearer realm="twiggy-genie"' });
        } else {
          app.log.error({ err: err instanceof Error ? err.message : String(err) }, "MCP request failed");
          writeJson(500, { error: { code: "INTERNAL_ERROR", message: "MCP request failed." } });
        }
      } else {
        res.end();
      }
    }
  });
}
