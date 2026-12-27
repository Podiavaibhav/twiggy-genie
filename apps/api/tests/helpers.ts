import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app";

export async function createTestApp(): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false });
  await app.ready();
  return app;
}

export interface EvalProfile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens?: string[];
  city?: string;
  budget?: number;
}

export async function getEvalToken(app: FastifyInstance, profile: EvalProfile): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/eval/token",
    payload: {
      diet: profile.diet,
      allergens: profile.allergens ?? [],
      city: profile.city ?? "Bengaluru",
      budget: profile.budget ?? 500,
    },
  });
  expect(res.statusCode, res.body).toBe(200);
  const body = res.json() as { token?: string };
  expect(typeof body.token).toBe("string");
  return body.token!;
}

export function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

export async function apiJson<T = unknown>(
  app: FastifyInstance,
  token: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<{ statusCode: number; body: T }> {
  const res = await app.inject({
    method,
    url,
    headers: authHeaders(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  let body: unknown;
  try {
    body = res.json();
  } catch {
    body = res.body;
  }
  return { statusCode: res.statusCode, body: body as T };
}
