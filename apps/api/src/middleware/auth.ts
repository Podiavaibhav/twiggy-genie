import type { FastifyRequest } from "fastify";
import { AppError, authenticateToken, type AuthContext } from "@twiggy/commerce";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

/** Parse an Authorization header. Returns null when absent, throws when malformed. */
export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer" || !parts[1]) {
    throw new AppError("UNAUTHENTICATED", "Malformed Authorization header. Use: Authorization: Bearer <token>.");
  }
  return parts[1];
}

export async function requireAuth(request: FastifyRequest, opts: { allowCookie?: boolean } = {}): Promise<AuthContext> {
  const bearer = extractBearerToken(request.headers.authorization);
  if (bearer) {
    return authenticateToken(bearer);
  }
  if (opts.allowCookie !== false) {
    const cookieToken = request.cookies?.twiggy_session;
    if (cookieToken) {
      return authenticateToken(cookieToken);
    }
  }
  throw new AppError("UNAUTHENTICATED", "Authentication required. Provide a bearer token or sign in.");
}

export function authPreHandler(allowCookie = true) {
  return async (request: FastifyRequest) => {
    request.auth = await requireAuth(request, { allowCookie });
  };
}

export function getAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw new AppError("UNAUTHENTICATED", "Authentication required.");
  return request.auth;
}
