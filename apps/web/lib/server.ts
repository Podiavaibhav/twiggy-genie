import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ProfileOutput } from "@twiggy/contracts";

export const SESSION_COOKIE = "twiggy_session";

export function getApiUrl(): string {
  return process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";
}

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export type ServerResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code?: string; message?: string };

export async function serverApiGet<T>(
  path: string,
  tokenOverride?: string | null,
): Promise<ServerResult<T>> {
  const token = tokenOverride ?? (await getSessionToken());
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(`${getApiUrl()}/api${path}`, { headers, cache: "no-store" });
    const body = (await res.json().catch(() => null)) as
      | { data?: T; error?: { code?: string; message?: string } }
      | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: body?.error?.code,
        message: body?.error?.message,
      };
    }
    return { ok: true, data: body?.data as T };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "API_UNAVAILABLE",
      message: "The Twiggy API is not reachable right now.",
    };
  }
}

export async function requireProfile(): Promise<ProfileOutput> {
  const token = await getSessionToken();
  if (!token) redirect("/login");
  const res = await serverApiGet<ProfileOutput>("/profile", token);
  if (!res.ok) {
    if (res.status === 401 || res.status === 404) redirect("/login");
    throw new Error(res.message ?? "Could not load your profile.");
  }
  return res.data;
}

export async function redirectIfAuthed(): Promise<void> {
  const token = await getSessionToken();
  if (!token) return;
  const res = await serverApiGet<ProfileOutput>("/profile", token);
  if (res.ok) redirect("/genie");
}
