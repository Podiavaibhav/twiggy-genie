import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_COOKIE = "twiggy_session";

function apiUrl(): string {
  return process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";
}

function isHttps(req: NextRequest): boolean {
  const forwarded = req.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0]?.trim() === "https";
  return req.nextUrl.protocol === "https:";
}

function cookieOptions(req: NextRequest, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttps(req),
    path: "/",
    maxAge,
  };
}

/**
 * Same-origin backend proxy. The browser never stores the API token; the
 * httpOnly `twiggy_session` cookie is exchanged for a Bearer header here.
 * NDJSON chat streams and SSE order streams are passed through unbuffered.
 */
async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await ctx.params;
  const suffix = path.join("/");
  if (suffix === "eval/token") {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Route not available through the browser proxy." } },
      { status: 404 },
    );
  }

  const target = new URL(`/api/${suffix}${req.nextUrl.search}`, apiUrl());
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const headers = new Headers();
  const incomingContentType = req.headers.get("content-type");
  if (incomingContentType) headers.set("content-type", incomingContentType);
  const incomingRequestId = req.headers.get("x-request-id");
  if (incomingRequestId) headers.set("x-request-id", incomingRequestId);
  if (token) headers.set("authorization", `Bearer ${token}`);

  let body: string | undefined;
  if (!["GET", "HEAD"].includes(req.method)) {
    body = await req.text();
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return NextResponse.json(
      { error: { code: "API_UNAVAILABLE", message: "The Twiggy API is not reachable right now." } },
      { status: 503 },
    );
  }

  const upstreamType = upstream.headers.get("content-type") ?? "";

  // Auth endpoints: keep the token in an httpOnly cookie, never expose it to JS.
  if (suffix === "auth/login" || suffix === "auth/signup") {
    const payload = (await upstream.json().catch(() => null)) as
      | { data?: { token?: string; user?: unknown; profile?: unknown }; error?: { code?: string; message?: string } }
      | null;
    if (!upstream.ok || !payload?.data?.token) {
      return NextResponse.json(
        payload ?? { error: { code: "INTERNAL_ERROR", message: "Authentication failed." } },
        { status: upstream.status },
      );
    }
    const res = NextResponse.json({ data: { user: payload.data.user, profile: payload.data.profile }, meta: {} });
    res.cookies.set(SESSION_COOKIE, payload.data.token, cookieOptions(req, 60 * 60 * 24 * 7));
    return res;
  }

  if (suffix === "auth/logout") {
    const res = NextResponse.json({ data: { success: true }, meta: {} });
    res.cookies.set(SESSION_COOKIE, "", cookieOptions(req, 0));
    return res;
  }

  if (upstreamType.includes("application/x-ndjson") || upstreamType.includes("text/event-stream")) {
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstreamType,
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: {
      "Content-Type": upstreamType || "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE, handle as PUT };
