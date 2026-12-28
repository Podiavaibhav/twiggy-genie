# Architecture

Twiggy Genie is a pnpm + Turborepo monorepo. The API, MCP server and agent all run in one Node process (`apps/api`), the web app runs separately (`apps/web`), and all business rules live in shared packages so REST, MCP and Genie cannot drift apart.

```
┌──────────────────────────┐        ┌───────────────────────────────────────────┐
│  apps/web (Next.js 15)   │        │  apps/api (Fastify 5)                     │
│  landing, auth, discover │        │  /api/auth /api/profile /api/eval/token   │
│  menus, Genie, orders    │        │  /api/restaurants /api/cart /api/orders   │
│  /api/backend/* proxy ───┼───────▶│  /api/agent/chat (NDJSON stream)          │
│  httpOnly session cookie │ Bearer │  /mcp (Streamable HTTP, 8 tools)          │
└──────────────────────────┘        └───────────────┬───────────────────────────┘
                                                    │
                     ┌──────────────────────────────┼──────────────────────────────┐
                     ▼                              ▼                              ▼
             packages/agent                 packages/commerce              packages/contracts
        deterministic + Gemini engines   guardrails, cart, orders,      Zod schemas shared by
        session state, card events       auth, profile, simulator       API, MCP, agent (!)
                     │                              │
                     └──────────────┬───────────────┘
                                    ▼
                         packages/database (Prisma)
                                    │
                              PostgreSQL 16
```

## Packages

| Package | Responsibility |
| --- | --- |
| `@twiggy/domain` | Constants/types, integer-paise money helpers, city centres, haversine ETA, order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, `CANCELLED`), diet strictness, open-hours parsing |
| `@twiggy/contracts` | Zod schemas for every REST input, eval token body, profile, cart, preview, order, chat request and each MCP tool input plus shared tool schemas |
| `@twiggy/config` | Repo-root discovery and `.env` loading for scripts |
| `@twiggy/database` | Prisma schema, initial SQL migration with extra constraints and GIN indexes, lazy Prisma client |
| `@twiggy/seed` | Stock and official-dataset seed providers; `runSeed()` idempotent upsert of catalog |
| `@twiggy/commerce` | Errors with stable codes + HTTP mapping, guardrails (diet/allergen/budget/safety summary), services: auth, profile, delivery ETA/orderability, restaurants, cart, orders, simulator, in-process event bus |
| `@twiggy/agent` | Intent extraction, Genie state machine, deterministic tool-driving engine, Gemini/AI SDK LLM engine, system prompt, session persistence, typed event stream |
| `@twiggy/evals` | Loads `dataset/twiggy_genie_v1/intents.json`, drives the agent end to end per intent, checks expectations, renders JSON/Markdown reports |

## Request paths

### REST

Routes in `apps/api/src/routes/*` are thin: parse input with a contract schema, call a commerce service, return `{ data, meta }` via `ok()`. Errors are normalised in `app.ts` into `{ error: { code, message, details? } }` using `ERROR_HTTP_STATUS` for `AppError` and `INVALID_INPUT` for Zod errors. Rate limits are registered per route (eval token 600/min, signup/login 30/min, agent chat 120/min, place order 60/min).

### Web proxy

`apps/web/app/api/backend/[...path]/route.ts` forwards browser requests to the API. It reads the httpOnly `twiggy_session` cookie and adds `Authorization: Bearer …`. Login/signup responses have their token stripped and stored in an httpOnly cookie on the web origin (Secure only when the request is HTTPS). Logout clears it. NDJSON (`agent/chat`) and SSE (`orders/:id/events`) are piped directly. `/eval/token` is blocked through the proxy.

Server Components (`lib/server.ts`) read the same cookie and call the API directly for profile, menu, orders and the public featured list.

### MCP

`apps/api/src/mcp/route.ts` mounts a stateless Streamable HTTP transport on `/mcp`. Every request must carry a valid Bearer token; the user id comes only from that token. `tools.ts` registers exactly eight tools, validates inputs with shared Zod schemas via `@modelcontextprotocol/sdk`'s `registerTool`, calls the same commerce services, and returns `structuredContent` plus text with a stable error envelope. See [MCP.md](MCP.md).

## Data model

String primary keys keep the dataset IDs (`R001`…`R120`, `D0001`…`D3000`). Users, carts, orders, confirmations and agent sessions use UUIDs. Money is stored as integer paise (`price_paise`, `total_paise`, …) and converted to integer rupees at the API/tool boundary.

Key tables:

- `restaurants`, `dishes` — catalog (see [DATA_IMPORT.md](DATA_IMPORT.md)).
- `users`, `user_profiles` — auth identity and hard safety rules (diet, allergens, city, coordinates, default budget, spice preference).
- `carts`, `cart_items` — one ACTIVE cart per user, single restaurant, version bumped on every mutation, totals recomputed server-side.
- `order_confirmations` — the transactional confirmation record. Stores **only SHA-256 hash** of the raw confirmation token, plus user, cart, cart version, cart fingerprint, profile fingerprint, total, budget limit, status (`PENDING/CONSUMED/EXPIRED/INVALIDATED`) and expiry.
- `orders`, `order_items`, `order_status_events` — immutable snapshots of dish name, price, diet and allergens, delivery address, totals, ETA and timeline. `next_transition_at` drives the simulator.
- `group_orders`, `group_order_members`, `group_order_items` — shared table for one kitchen, 6-character code, member names and dish lines, host checkout state and the placed order link.
- `agent_sessions`, `agent_messages` — Genie state (`state` JSON) and conversation transcript per user/session key.
- `user_preferences`, `user_memory_profiles` — remembered tastes, usual order summary and mentioned cravings for Foodspace.

Migration extras in SQL: `CHECK` constraints for positive quantities/prices, partial unique index for a single active cart per user, unique active pending confirmation per cart, GIN indexes on allergen arrays, case-insensitive trigram-friendly search indexes on names.

## Order flow and confirmation model

1. **Cart** — `addToCart` re-validates dish availability, restaurant open status, delivery range, diet and allergens server-side, enforces one restaurant per cart (409 `CART_RESTAURANT_MISMATCH` unless `replaceExistingRestaurant`), recomputes totals from current prices, bumps cart `version`, and invalidates pending previews.
2. **Preview** — `previewOrder` re-checks the cart, restaurant, profile, budget (fees + taxes included) and high-value rule, then creates a confirmation row and returns the raw token once. Preview is `committed: false`; it never creates an order. Budget overrun returns 422 `BUDGET_EXCEEDED` with `{total, budget, overBy}` unless `acknowledgeBudgetOverride` is set, which records the approved limit for that order only.
3. **Place** — `placeOrder` opens a transaction, locks the confirmation row with `SELECT … FOR UPDATE`, verifies ownership, status, expiry, cart version, recomputed cart fingerprint, profile fingerprint, total and budget, requires `highValueAcknowledged` above ₹2,000, then conditionally marks the confirmation `CONSUMED` (single-use) and writes the order + items + initial status event. Violations return `CONFIRMATION_REQUIRED/INVALID/EXPIRED/ALREADY_USED`, `CART_CHANGED`, `PROFILE_CHANGED`, `BUDGET_EXCEEDED` or `HIGH_VALUE_ACK_REQUIRED`.
4. **Simulate & track** — the simulator polls persisted `next_transition_at` and advances statuses idempotently, emitting events on the in-process bus. `GET /api/orders/:id/events` streams SSE; the order page and Genie chat order cards subscribe to it for live status updates (the order page keeps a slow poll as fallback). Cancellation is allowed only in `PLACED` or `ACCEPTED`; later statuses return `ORDER_NOT_CANCELLABLE` (409).

Fingerprints are SHA-256 hashes over canonical JSON of cart contents/prices/restaurant and of the profile fields that affect safety (diet, allergens, city, address, budget), so any silent change invalidates the preview.

## Genie agent

`packages/agent/src/index.ts` chooses the engine:

- **Deterministic** (`deterministic.ts`): parses constraints with `intent.ts`; drives the same commerce services as the API; emits typed events (`session`, `state`, `tool-call`, `tool-result`, `card`, `text-delta`, `done`, `error`). Handles one-confirmation ordering: direct order requests auto-pick a safe match, add, and preview; cart edits re-preview; semantic yes replies place; budget and high-value warnings are folded into the same confirmation. Also handles recommendations, clarification, remove/swap, restaurant switches, tracking and cancellation. When an exact dish or cuisine is unavailable it keeps every safety constraint and offers safe alternatives with a clear explanation.
- **LLM** (`llm.ts`): Google Gemini (`@ai-sdk/google`, `MODEL_NAME=gemini-3.5-flash-lite`, `GEMINI_API_KEY`) through AI SDK `streamText` with tools wrapping the same service functions. The system prompt pins the one-confirmation protocol: it must add, preview, and ask one concise confirmation (including any high-value/budget warning); `place_order` is gated on stage `AWAITING_CONFIRMATION`, a clear affirmative reply (`yes`, `ok`, `looks good`, `theek hai`, `haan`), a matching confirmation ID, and high-value/budget acknowledgement covered by that confirmation. Same-turn preview + placement is blocked except after a budget-override confirmation. If the key is missing, `auto` falls back to deterministic.

State is a typed JSON object per session (`stage`, `constraints`, `lastRecommendations`, selected dish IDs, preview confirmation ID/total/high-value flags, budget override approval, pending switch/swap, last order). Messages and final state are persisted after each turn. The chat endpoint writes newline-delimited JSON; the web client parses it incrementally, updates the thread, tool trace and cart panel live, and can stop generation (aborting does not undo a placed order).

## Group orders

`apps/api/src/routes/group.routes.ts` exposes the shared table. The host creates a group order for one open kitchen; the service returns a 6-character code and `/group/<code>` link. Friends open the link without an account, enter a name and add dishes through the same commerce checks (open kitchen, delivery range, diet and allergens of the host profile). Friends can change or remove only their own lines (`memberName`). The host's checkout rebuilds the host cart from the table, runs the normal `previewOrder` with all budget and safety rules, and places with the exact confirmation ID through `confirmGroupOrder`. Codes expire after 24 hours.

## Foodspace context

The Foodspace tab combines three read models:

- **Moment context** (`GET /api/agent/moment`): IST clock, part of day, city and live weather from Open-Meteo (optional; falls back to the clock).
- **Taste memory** (`GET /api/agent/memory`): usual order, favourite dishes, mentioned cravings and conversation count, built from past orders and chat messages.
- **Suggestions**: the web app calls `/api/commerce/search` with a query chosen from the clock, weather and selected mood, then fills the grid with top-rated safe dishes. Every dish passes the same backend safety filters.

## Voice

`apps/api/src/routes/voice.routes.ts` proxies short recordings to Deepgram (`nova-3`, `language=multi`) for English, Hindi and Hinglish. Audio is held in memory for the request only and is not stored. Without `DEEPGRAM_API_KEY` the status route reports `configured: false` and transcription returns a clear 503 message. Reply read-aloud uses the browser Speech Synthesis API.

## Trade-offs

- **Shared packages over duplicated logic**: REST, MCP and the agent all call the same commerce services and Zod contracts, so guardrails cannot drift. The cost is a larger build graph and a `pnpm` workspace that must be installed before any app can run.
- **One API process for REST, MCP and agent**: simpler deployment and in-process SSE/event bus for live order updates on Railway. The trade-off is that horizontal scaling would need the event bus moved to PostgreSQL/Redis pub-sub because SSE subscribers are process-local.
- **Two agent engines**: the deterministic engine gives reproducible, zero-cost evals and a safe fallback when no model key is present; the Gemini engine gives natural, flexible conversation. Keeping both means two code paths to maintain, but every side effect is shared.
- **Model never trusted for safety**: confirmation tokens are hashed at rest, single-use, TTL-bound and tied to cart/profile fingerprints, and the LLM is gated in code (`AWAITING_CONFIRMATION`, explicit affirmative, matching confirmation ID). This limits the model's freedom (it must follow a strict protocol) in exchange for safe ordering.
- **PostgreSQL + Prisma with hand-written SQL extras**: Prisma keeps services typed and migrations portable, while raw SQL adds CHECK constraints, partial unique indexes and GIN indexes Prisma cannot express. The cost is a two-step migration workflow.
- **Agent state as JSON on the session row**: quick to evolve and fast to load for a single conversation. Normalising every state field into columns would make analytics easier but adds migrations for every prompt change.
- **Simulated orders and in-app dataset**: the demo has no real payment, restaurant or delivery integration, which keeps the build self-contained and testable; real fulfillment would require adapters behind the same service interfaces.
- **Deepgram behind a server proxy**: keeps the API key off the client and supports English/Hindi/Hinglish. The cost is an optional external dependency; without a key, typing still works.
- **Same-origin web proxy + httpOnly cookie**: the browser never stores the bearer token, reducing XSS blast radius. Vercel therefore needs a server-side `API_URL` pointing at Railway, and the API needs `WEB_URL` set for redirects/origin checks.

## Frontend design system

Tokens live in `apps/web/styles/tokens.css` and are mapped into Tailwind (`tailwind.config.ts`): background `#0c0b0b`, elevated `#151311`, cream `#efe3cf`, bronze accent `#b9803a`, muted tones, thin borders, panel radii, shadow. Gelasio (editorial serif) and Inter (UI) are loaded with `next/font`. App screens use restrained editorial styling (`.tg-app` scope): sentence-case eyebrows, serif headings, hairline dividers, quiet borders, short entrance motion and bronze only for the primary action, selections and key figures. The login and signup pages keep their original styling because they are outside `.tg-app`. See [UI.md](UI.md).

Screens: `/` landing, `/login`, `/signup`, `/order` (Discover; `/discover` and `/restaurants` redirect here), `/restaurants/[id]`, `/genie` (three-column workspace), `/foodspace` (My Foodspace), `/group/[code]` (public group order), `/orders`, `/orders/[id]` (live tracker), `/profile`. The Genie workspace collapses the tool trace into an activity sheet below desktop width and the cart lives in the header drawer there.
