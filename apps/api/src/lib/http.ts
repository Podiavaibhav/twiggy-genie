import type { FastifyReply } from "fastify";
import { AppError } from "@twiggy/commerce";

export function ok<T>(data: T, meta: Record<string, unknown> = {}): { data: T; meta: Record<string, unknown> } {
  return { data, meta };
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  opts: { secure: boolean; maxAgeSeconds: number },
): void {
  reply.setCookie("twiggy_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: opts.secure,
    path: "/",
    maxAge: opts.maxAgeSeconds,
  });
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie("twiggy_session", { path: "/", httpOnly: true, sameSite: "lax", secure });
}

export function parseCsv(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) {
    return value.flatMap((v) => String(v).split(",")).map((s) => s.trim()).filter(Boolean);
  }
  const str = String(value).trim();
  if (!str) return undefined;
  return str.split(",").map((s) => s.trim()).filter(Boolean);
}

export function parseBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "boolean") return value;
  return ["true", "1", "yes", "on"].includes(String(value).toLowerCase());
}

export function notFoundEnvelope() {
  return { error: { code: "NOT_FOUND", message: "Route not found." } };
}

export { AppError };
