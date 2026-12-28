# Twiggy Genie

**An AI food-ordering concierge for India's best kitchens. Tell Genie what you're craving — it searches real restaurants and dishes, enforces your diet, allergies, delivery time and budget, and places nothing without your explicit confirmation.**

[![Live Web App](https://img.shields.io/badge/Live_Demo-Vercel-000000?logo=vercel&logoColor=white)](https://twiggy-genie-neon-six.vercel.app)
[![Live API](https://img.shields.io/badge/API-Railway-0B0D0E?logo=railway&logoColor=white)](https://api-production-62d15048.up.railway.app/api/health)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-4B32C3)](https://api-production-62d15048.up.railway.app/mcp)
[![Node](https://img.shields.io/badge/Node-20%2B-3C873A?logo=node.js&logoColor=white)](https://nodejs.org)
[![pnpm](https://img.shields.io/badge/pnpm-9-F69220?logo=pnpm&logoColor=white)](https://pnpm.io)

> **Live demo:** [https://twiggy-genie-neon-six.vercel.app](https://twiggy-genie-neon-six.vercel.app) · **API health:** [https://api-production-62d15048.up.railway.app/api/health](https://api-production-62d15048.up.railway.app/api/health) · **MCP:** `https://api-production-62d15048.up.railway.app/mcp`
>
> Demo notice: orders are simulated. No real restaurant, payment processor or delivery partner is contacted.

---

## 30-second overview

Twiggy Genie is a working commerce system with an AI interface, not a chatbot with pretend commerce.

- **Web app** (Next.js 15) — landing, auth, Discover, kitchen menus, Genie workspace, My Foodspace, group orders, checkout and live order tracking.
- **API + MCP server** (Fastify + Prisma + PostgreSQL) — authenticated per-user commerce, safety guardrails, streaming chat, and a stateless MCP endpoint exposing exactly 8 tools.
- **Genie agent** — Google Gemini (`gemini-3.5-flash-lite`, Vercel AI SDK) for natural conversation plus a deterministic engine for reproducible evaluations and zero-key fallback.
- **Real dataset** — 120 restaurants, 3,000 dishes and 40 evaluation intents in `dataset/twiggy_genie_v1/`.
- **One source of truth** — REST, MCP and Genie all call the same shared commerce services and Zod contracts. The model can never bypass diet, allergen, budget, high-value or confirmation rules because those are enforced in backend code.

The original brief lives in the private brief; it is not tracked in this repository.

---

## Live demo — 5-minute judge path

| Surface | URL |
| --- | --- |
| **Web app** | [https://twiggy-genie-neon-six.vercel.app](https://twiggy-genie-neon-six.vercel.app) |
| **Sign in** | [https://twiggy-genie-neon-six.vercel.app/login](https://twiggy-genie-neon-six.vercel.app/login) |
| **API health** | [https://api-production-62d15048.up.railway.app/api/health](https://api-production-62d15048.up.railway.app/api/health) |
| **MCP endpoint** | `https://api-production-62d15048.up.railway.app/mcp` |

1. Open the live web app in an **incognito window** and sign in with a demo account below.
2. Go to **Discover** or **Genie** and ask something like:
   > "Find something spicy and vegetarian under ₹300, no peanuts, arriving in 30 minutes."
3. Watch Genie search real dishes, show its tool trace and keep unsafe dishes out of the recommendations.
4. Add a dish, say **"make it two"**, then **"swap that for something less spicy"**, and review the cart.
5. Preview the order, confirm explicitly, and watch the simulated status advance live on the order page.
6. Try the MCP endpoint with a fresh evaluation token (see [MCP server](#mcp-server)).
7. Optionally run `pnpm eval` locally to reproduce the 40/40 deterministic evaluation.

No static demo video or screenshot files are committed; the live deployment above is the primary demo.

---

## Test logins

`pnpm demo:users` (idempotent) creates two public demo accounts. The same accounts exist in the hosted database.

| Email | Password | Profile |
| --- | --- | --- |
| `demo@twiggy.test` | `TwiggyDemo123!` | Bengaluru · vegetarian · peanut allergy · ₹500 budget |
| `nonveg@twiggy.test` | `TwiggyDemo123!` | Mumbai · non-vegetarian · no allergies · ₹800 budget |

These credentials are intentionally public demo logins. Never reuse this password for real users.

---

## Key features & feature status

| Area | What works today | Status |
| --- | --- | --- |
| **Auth & profile** | Signup/login with Argon2id + JWT HS256, httpOnly `twiggy_session` cookie through the web proxy, profile with diet, allergens, city, address, budget and spice preference. Profile changes invalidate pending previews. | ✅ Working |
| **Discovery** | Merged restaurant list and search at `/order` (Discover): query, cuisine, rating, price, ETA, closed status, dish-level safety filtering, empty/error states; closed kitchens are hidden/not orderable. `/discover` and `/restaurants` redirect there. | ✅ Working |
| **Restaurant menu** | Categories, diet/spice/allergen disclosure, ingredients when present, unavailable/closed states, cart replacement prompt when switching restaurants. | ✅ Working |
| **Cart** | One restaurant per cart, quantity controls, server-computed subtotal + delivery + taxes, budget warnings, cart panel in Genie and header drawer. | ✅ Working |
| **Preview & placement** | Server-generated preview with short-lived confirmation ID, safety checklist, budget override consent, high-value acknowledgement above ₹2,000, single-use confirmation, simulated order placement and cancellation while `PLACED`/`ACCEPTED`. | ✅ Working |
| **Genie workspace** | Three-column desktop layout (conversation, tool trace, cart), mobile activity sheet, streaming NDJSON, stop button, suggestion chips, structured cards, session restore per tab, reduced-motion support. | ✅ Working |
| **Genie engines** | Deterministic engine (no key needed; default for evals and fallback) and LLM engine using **Google Gemini** `gemini-3.5-flash-lite` via `@ai-sdk/google`. | ✅ Gemini configured live; deterministic 40/40 eval |
| **Preference memory** | Remembers past orders; "my usual" / "repeat my usual order" re-adds the latest non-cancelled order after normal safety checks and never places without confirmation. | ✅ Working |
| **My Foodspace** | Time-of-day greeting, live IST clock, weather card when Open-Meteo is available, clock/weather/mood-based picks, group-order entry and usual order. | ✅ Working |
| **Group orders** | Host creates a shared table for one open kitchen; 6-character code; friends add/remove their own dishes without an account; host checks out with the normal preview + confirmation flow. Open for 24 hours. | ✅ Working |
| **Voice input** | Mic in Genie transcribes English, Hindi and Hinglish through Deepgram `nova-3`; audio is held in memory only and never stored. | ⚙️ Requires `DEEPGRAM_API_KEY` |
| **MCP server** | Stateless Streamable HTTP at `/mcp`, Bearer auth only, exactly 8 typed tools, structured content, stable error codes, user scoping from the token. | ✅ Working |
| **Live order updates** | SSE stream on the order page and Genie order cards, with polling fallback. | ✅ Working |
| **Evaluations** | 40 real dataset intents run end to end with task success, safety violations, tool calls, latency, tokens and cost reporting. | ✅ 40/40 deterministic |
| **REST API** | All required routes and error codes implemented and covered by API integration tests. | ✅ Working |

---

## Architecture

```mermaid
flowchart LR
  U[User] --> W[Next.js Web App]
  C[Claude / Cursor / MCP Inspector] -->|Bearer JWT| M["/mcp Streamable HTTP"]
  W -->|"/api/backend/* proxy<br/>httpOnly cookie → Bearer"| A[Fastify API + Agent]
  A --> G[Genie Agent<br/>deterministic + Gemini]
  A --> M
  G --> T[Shared Commerce Services]
  M --> T
  T --> DB[(PostgreSQL 16 + Prisma)]
  T --> S[Order Simulator]
  S -->|persisted transitions| DB
  S -->|SSE events| W
  V[Deepgram optional] <-->|server-side proxy| A
```

```
apps/
  api/        Fastify REST API, MCP endpoint (/mcp), agent chat stream, SSE, tests
  web/        Next.js 15 app (landing, auth, Discover, menus, Genie, Foodspace, group order, profile, orders)
packages/
  domain/     Shared types, paise money, cities, ETA math, order lifecycle
  contracts/  Zod schemas for every REST request/response and MCP tool
  config/     .env loading + repo root helper
  database/   Prisma schema, SQL migration (constraints, GIN indexes), client
  seed/       Dataset importer (Stock + Official dataset providers)
  commerce/   Auth, profile, restaurants, cart, orders, simulator, guardrails
  agent/      Genie: intent parsing, state/session persistence, deterministic + Gemini engines
  evals/      Dataset-driven evaluation runner and reports
scripts/      seed, eval, eval-token, reset-demo entrypoints
dataset/      twiggy_genie_v1 (120 restaurants, 3,000 dishes, 40 intents)
docs/         Architecture, API, MCP, security, evaluation, data import, UI
```

The web app talks to the API through a same-origin proxy (`/api/backend/*`). The browser never sees the bearer token: the proxy exchanges the httpOnly `twiggy_session` cookie for an `Authorization: Bearer` header and streams NDJSON/SSE responses through unbuffered.

Full diagrams, ER model, trust boundaries, confirmation state machine and trade-offs: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## Tech stack

| Layer | Stack |
| --- | --- |
| Monorepo | pnpm 9 workspaces + Turborepo + TypeScript 5.9 |
| API | Fastify 5, Zod, Pino, JWT (HS256), Argon2id, rate limiting |
| MCP | `@modelcontextprotocol/sdk` stateless Streamable HTTP, strict Zod tool schemas |
| Agent | Vercel AI SDK + `@ai-sdk/google` (`gemini-3.5-flash-lite`); deterministic fallback engine |
| Data | PostgreSQL 16 + Prisma 6 + hand-written SQL constraints/indexes |
| Web | Next.js 15 App Router, React 19, Tailwind CSS, Framer Motion, Radix primitives |
| Voice | Deepgram `nova-3` (optional, server-side proxy) |
| Evals | Custom end-to-end runner over the 40 dataset intents |
| Hosting | Web on Vercel; API + MCP on Railway (Dockerfile); PostgreSQL on Railway |

---

## Local setup

**Prerequisites:** Node.js 20+ (`.nvmrc` pins 22), pnpm 9 (`corepack enable`), PostgreSQL 16 (Docker or local).

```bash
git clone https://github.com/podiavaibhav/twiggy-genie.git
cd twiggy-genie
pnpm install
cp .env.example .env          # then set JWT_SECRET and DATABASE_URL
```

Start PostgreSQL (choose one):

```bash
# Option A: Docker (repo includes docker-compose.yml)
docker compose up -d postgres
# .env: DATABASE_URL=postgresql://postgres:postgres@localhost:5432/twiggy_genie

# Option B: any PostgreSQL 16 instance
# .env: DATABASE_URL=postgresql://<user>@<host>:<port>/twiggy_genie
```

Generate Prisma client, migrate, seed and run:

```bash
pnpm db:generate
pnpm db:migrate
pnpm seed                     # imports 120 restaurants + 3,000 dishes from dataset/twiggy_genie_v1
pnpm demo:users               # creates the two demo test logins
pnpm dev:api                  # API + MCP on http://127.0.0.1:4000 (MCP at /mcp)
pnpm dev:web                  # web on http://127.0.0.1:3000
# or: pnpm dev                # both via Turborepo
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000), sign in or create a profile, and talk to Genie.

---

## Environment variables

Copy `.env.example` to `.env`. No real secrets are committed; `.env`, `.env.local` and `.env.*` (except `.env.example`) are gitignored.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | ✅ | — | PostgreSQL connection string |
| `JWT_SECRET` | ✅ | — | Signing secret (≥16 chars; use `openssl rand -hex 32`) |
| `PORT` / `HOST` | — | `4000` / `127.0.0.1` | API bind address |
| `WEB_URL` | — | `http://localhost:3000` | Web origin for cookies/CORS/redirects |
| `API_URL` | Web | `http://localhost:4000` | Server-side API URL used by the Next.js proxy and server components |
| `MCP_PUBLIC_URL` | — | `http://127.0.0.1:4000/mcp` | Public MCP URL logged by the server |
| `MODEL_PROVIDER` | — | `google` | Genie model provider |
| `GEMINI_API_KEY` | LLM | — | Google AI Studio key (`GOOGLE_GENERATIVE_AI_API_KEY` also accepted); omit to use the deterministic engine |
| `MODEL_NAME` | — | `gemini-3.5-flash-lite` | Gemini model for Genie |
| `AGENT_ENGINE` | — | `auto` | `auto` \| `deterministic` \| `off` |
| `JWT_ISSUER` / `JWT_AUDIENCE` | — | `twiggy-genie` / `twiggy-commerce` | JWT claims validation |
| `ACCESS_TOKEN_TTL_SECONDS` | — | `3600` | Bearer token lifetime |
| `ORDER_SIMULATOR_ENABLED` | — | `true` | Advances orders on persisted timers |
| `ORDER_SIMULATOR_STEP_SECONDS` | — | `20` | Simulator step interval |
| `ORDER_CONFIRMATION_TTL_SECONDS` | — | `300` | Preview confirmation lifetime |
| `HIGH_VALUE_CONFIRMATION_THRESHOLD` | — | `2000` | ₹ threshold requiring extra acknowledgement |
| `DEMO_MODE` / `EVAL_TOKEN_ENABLED` | — | `true` / `true` | Demo behaviour and `/api/eval/token` availability |
| `ENFORCE_OPEN_HOURS` | — | `false` | Use wall-clock hours in addition to dataset open flag |
| `DATASET_DIR` | — | `dataset/twiggy_genie_v1` | Seed dataset path |
| `DEEPGRAM_API_KEY` | Voice | — | Optional Deepgram speech-to-text key |
| `DEEPGRAM_MODEL` | — | `nova-3` | Deepgram model |
| `AGENT_MAX_STEPS` / `AGENT_MAX_TOOL_CALLS` / `AGENT_TIMEOUT_MS` | — | `10` / `18` / `45000` | Agent limits |
| `MODEL_INPUT_COST_PER_MTOK` / `MODEL_OUTPUT_COST_PER_MTOK` | — | `0.15` / `0.75` | Estimated LLM cost for evals |
| `REDIS_URL` | — | `redis://localhost:6379` | Reserved; not required for the current demo |

---

## Database migration and seed

```bash
pnpm db:generate              # prisma generate
pnpm db:migrate               # prisma migrate deploy
pnpm seed                     # idempotent upsert of 120 restaurants + 3,000 dishes
pnpm demo:users               # idempotent demo accounts
pnpm reset:demo               # clear users, carts, orders, sessions; keep catalog
```

The importer keeps the supplied dataset's IDs (`R001`…`R120`, `D0001`…`D3000`) so evaluation fixtures and MCP demos are deterministic. See [docs/DATA_IMPORT.md](docs/DATA_IMPORT.md).

---

## Evaluation token & MCP server

### Mint a fresh evaluation token

`POST /api/eval/token` creates a fresh EVAL user every time and returns **strictly** `{ "token": "..." }`:

```bash
curl -sS -X POST https://api-production-62d15048.up.railway.app/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"eyJ..."}
```

Locally, use `http://127.0.0.1:4000/api/eval/token` or `pnpm create:eval-token -- --diet veg --city Bengaluru --allergens peanut --budget 500`.

### Connect an MCP client

Endpoint: **`https://api-production-62d15048.up.railway.app/mcp`** (local: `http://127.0.0.1:4000/mcp`).
Transport: **stateless Streamable HTTP**. Auth: **`Authorization: Bearer <token>` only** — use an eval token or a login/signup JWT. No token is stored in this repo.

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://api-production-62d15048.up.railway.app/mcp",
      "headers": {
        "Authorization": "Bearer <FRESH_EVAL_OR_SESSION_TOKEN>"
      }
    }
  }
}
```

The host derives the user from the bearer token. Tools never accept a `userId`.

### Tools — exactly eight

| Tool | Input | What it does |
| --- | --- | --- |
| `search_restaurants` | `{ query?, city?, cuisine?[], diet?, excludeAllergens?[], maxPrice?, maxTotalBudget?, minRating?, maxEtaMinutes?, spiceLevel?, openNow?, limit? }` | Searches open restaurants in the user's city; applies profile diet/allergens and budget strictly; returns safe matching dishes, ETA and warnings. |
| `get_menu` | `{ restaurantId, category?, diet?, excludeAllergens?, includeUnavailable? }` | Returns restaurant, categories and dishes filtered for the user's diet/allergens. |
| `add_to_cart` | `{ dishId, quantity 1..20, replaceExistingRestaurant? }` | Validates availability, open status, delivery range, diet and allergens; one restaurant per cart; recomputes totals; invalidates previews. |
| `view_cart` | `{}` | Returns the authenticated user's active cart, totals, ETA and safety summary. |
| `preview_order` | `{ acknowledgeBudgetOverride?, perOrderBudget? }` | Re-checks everything and returns a preview + single-use confirmation token. Never places an order. |
| `place_order` | `{ confirmationId, highValueAcknowledged? }` | Consumes a valid, unexpired confirmation bound to the user/cart/version/total and creates the simulated order. |
| `track_order` | `{ orderId?, publicOrderNumber? }` (one required) | Returns the user's own order with status, timeline, totals and cancellation eligibility. |
| `cancel_order` | `{ orderId, reason? }` | Cancels only in `PLACED` or `ACCEPTED`; later statuses return `ORDER_NOT_CANCELLABLE`. |

Ordering protocol: `search_restaurants`/`get_menu` → `add_to_cart` → `view_cart` → `preview_order` → `place_order`. Calling `place_order` without a valid confirmation fails; reusing, expiring, changing the cart/profile or using another user's confirmation fails with a stable error code.

Full MCP guide and raw JSON-RPC check: **[docs/MCP.md](docs/MCP.md)**.

---

## REST API surface

Base URL (hosted): `https://api-production-62d15048.up.railway.app`. Successful responses use `{ "data": ..., "meta": {} }` except `/api/eval/token` (`{ "token" }`); errors use `{ "error": { "code", "message", "details"? } }`. Auth is `Authorization: Bearer <JWT>` or the httpOnly `twiggy_session` cookie.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/health` | none | Service + database health |
| GET | `/api/meta` | none | Demo flags and thresholds |
| GET | `/api/featured` | none | Public landing-page featured kitchens |
| POST | `/api/eval/token` | none | Fresh eval user; returns `{ token }` |
| POST | `/api/auth/signup` · `/api/auth/login` · `/api/auth/logout` | none (logout optional) | Auth + cookie |
| GET | `/api/auth/me` · `/api/profile` · PATCH `/api/profile` | Bearer | Identity and safety profile |
| GET | `/api/restaurants` · POST `/api/commerce/search` | Bearer | Search with diet/allergen/budget/ETA filters |
| GET | `/api/restaurants/:id` · `/api/restaurants/:id/menu` · `/api/dishes/:id` | Bearer | Menu, orderability and dish details |
| GET | `/api/cart` · POST `/api/cart/items` · PATCH `/api/cart/items/:id` · DELETE `/api/cart/items/:id` · DELETE `/api/cart` | Bearer | Cart operations and validation |
| POST | `/api/orders/preview` · POST `/api/orders/place` | Bearer | Preview → single-use confirmation → order |
| GET | `/api/orders` · `/api/orders/:id` · GET `/api/orders/:id/events` | Bearer | List, details and SSE live status |
| POST | `/api/orders/:id/cancel` | Bearer | Cancel in allowed states |
| POST | `/api/agent/chat` | Bearer | Streaming NDJSON Genie reply + tool events |
| GET | `/api/agent/moment` · `/api/agent/memory` · `/api/agent/sessions/:sessionKey` | Bearer | Foodspace context and session restore |
| GET | `/api/voice/status` · POST `/api/voice/transcribe` | Bearer | Optional Deepgram voice input |
| POST | `/api/group-orders` · GET `/api/group-orders` | Bearer | Create/list shared tables |
| GET | `/api/group-orders/:code` | optional | Public shared table view |
| POST/PATCH/DELETE | `/api/group-orders/:code/items[/:itemId]` | none | Friends add/edit/remove their own lines |
| POST | `/api/group-orders/:code/checkout` · `/api/group-orders/:code/confirm` | Bearer (host) | Host preview and placement |
| POST/GET | `/mcp` | Bearer | MCP Streamable HTTP (8 tools) |

Full request/response contracts and error codes: **[docs/API.md](docs/API.md)**.

---

## Safety, guardrails & confirmation flow

- **Diet and allergens are hard constraints.** Profile restrictions merge with the current request using the stricter rule; allergen exclusions are additive. Filtering happens in backend services before the model ever sees candidates.
- **Allergen safety is never inferred from descriptions.** Dishes with unknown data are handled conservatively; adversarial prompt-injection text in restaurant/dish descriptions is stripped and never treated as instructions.
- **Budget includes fees.** Restaurant/dish prices, delivery fee and taxes are computed server-side. An order over budget returns `BUDGET_EXCEEDED` with `{ total, budget, overBy }` unless the user explicitly acknowledges a per-order override.
- **High-value orders above ₹2,000 require explicit acknowledgement.** Placement requires `highValueAcknowledged: true`; Genie includes the warning in its single final confirmation, and the web checkout uses a checkbox.
- **Nothing is placed without explicit confirmation.**

```
Cart → Preview → Confirmation → Place
          │           │            │
          │           │            └─ transactional: lock confirmation row, verify owner, expiry,
          │           │               cart version, cart/profile fingerprints, total, budget,
          │           │               high-value ack; mark CONSUMED once; write order + timeline
          │           └─ short-lived, user-bound, single-use confirmation token (only SHA-256 hash stored)
          └─ re-validates cart, restaurant open state, delivery range, safety, totals, ETA, budget
```

Any cart mutation, profile change, price/availability change or expiry invalidates the preview. Replaying a consumed confirmation returns `CONFIRMATION_ALREADY_USED`; cross-user confirmations fail ownership checks with no resource disclosure.

More: **[docs/SECURITY.md](docs/SECURITY.md)**.

---

## Evaluation methodology & results

`pnpm eval` runs the 40 supplied dataset intents end to end against a fresh evaluation user for each case, invoking the real agent/commerce path and inspecting actual cart/order outcomes—not just the assistant's final text. It writes `artifacts/evals/latest.{json,md}` (gitignored) with task success, constraint/allergen/diet/budget/confirmation/ownership violations, tool calls, latency and estimated cost.

**Deterministic engine — 40 dataset intents (run 2026-12-25):**

| Metric | Result |
| --- | --- |
| Task success | **40/40 (100%)** |
| Constraint violations | 0 |
| Allergen / diet / budget / confirmation / ownership violations | 0 |
| Average tool calls per intent | 1.78 |
| Average latency | 21.2 ms |
| P95 latency | 45 ms |
| Tokens (input / output) | 0 / 0 |
| Estimated model cost (total / avg per intent) | $0.0000 / $0.0000 |

For `pnpm eval -- --engine=llm`, tokens come from the provider and cost is estimated from `MODEL_INPUT_COST_PER_MTOK` (default 0.15) and `MODEL_OUTPUT_COST_PER_MTOK` (default 0.75).

**Honest status of the LLM eval:** the live Gemini engine (`gemini-3.5-flash-lite`) was verified on a real tool-calling turn that called `search_restaurants` and answered correctly. A full 40-intent LLM eval has **not** been run; one limited LLM eval case did not satisfy the `max_total` assertion. The deterministic engine remains the reproducible evaluation baseline and the zero-key fallback.

Methodology details and failure categories: **[docs/EVALUATION.md](docs/EVALUATION.md)**.

---

## Verified checks

Run on 2026-12-27 (and earlier test runs for the code paths):

- `pnpm typecheck` — all 10 workspace typecheck tasks pass.
- `pnpm test` — all test suites pass: commerce 18/18, agent 8/8, API 22/22 (including 7 MCP tests) and remaining package suites.
- `pnpm --filter @twiggy/web build` — production build passes.
- `pnpm eval` (deterministic) — **40/40 intents passed**, 0 safety/constraint violations.
- Live Gemini check — one real Genie turn with `gemini-3.5-flash-lite` called `search_restaurants` and answered correctly.
- MCP Inspector CLI — `tools/list` returned exactly the 8 typed tools; `tools/call search_restaurants` succeeded.
- Hosted smoke checks — Vercel home/login return 200; Vercel `/api/backend/health` returns 200 through the API proxy; Railway `/api/health` reports database up; demo login returns 200 on the hosted API.

---

## AI usage log

### In the product

- **Genie LLM engine** — Google Gemini `gemini-3.5-flash-lite` called through `@ai-sdk/google` and the Vercel AI SDK. It plans tool calls (`search_restaurants`, `get_menu`, cart, preview, order, group-order tools) and writes the natural-language reply. All safety, budget, high-value and confirmation rules are enforced by backend services, not by the model; the model is gated from calling `place_order` outside the explicit confirmation state.
- **Deterministic engine** — no model calls. It powers the default evaluation run and is the fallback when `GEMINI_API_KEY` is unset.
- **Voice input** — Deepgram `nova-3` speech-to-text when `DEEPGRAM_API_KEY` is configured; audio is not stored.
- **Privacy** — model keys stay server-side; chat transcripts and profiles stay in the app's PostgreSQL database and are not used for training.

### During development

- AI coding assistants were used for implementation, refactoring and documentation drafting. Every change was reviewed and verified with `pnpm typecheck`, `pnpm test` and `pnpm eval`.
- Verified model provider: **Google Gemini** (Gemini API key from Google AI Studio). No model provider keys are committed to this repository.

---

## Deployment details

**Live topology**

```
Browser ──HTTPS──▶ Vercel (Next.js web, apps/web)
                      │  /api/backend/* (server-side proxy, API_URL)
                      ▼
                  Railway service "api" (Dockerfile)
                   ├─ Fastify REST + MCP + agent (:4000, PORT=4000)
                   └─ PostgreSQL service "Postgres" (private network, DATABASE_URL)
```

- **Railway project:** `twiggy-genie` — one `api` service built from the root `Dockerfile`, plus a managed `Postgres` service.
- **Vercel project:** `twiggy-genie` — Root Directory `apps/web`; `API_URL` set for Production and Preview to the Railway URL.
- The Docker image installs the pnpm workspace with dev dependencies (needed for `tsx` and Prisma CLI), generates the Prisma client, copies the dataset/scripts and runs `prisma migrate deploy` before starting the API.

**Reproduce the deployment**

```bash
# 0) Public repo hygiene — only .env.example is tracked; .env, .env.local and MVP.md are ignored
git status --short

# 1) Railway: create project, Postgres, API service and domain
railway login
railway init --name twiggy-genie
railway add --database postgres
railway add --service api
railway domain --service api          # copy the https://... domain

# Set API variables (use your own freshly generated JWT_SECRET and Gemini key)
railway variable set \
  'DATABASE_URL=${{Postgres.DATABASE_URL}}' \
  NODE_ENV=production \
  HOST=0.0.0.0 \
  PORT=4000 \
  MODEL_PROVIDER=google \
  MODEL_NAME=gemini-3.5-flash-lite \
  GEMINI_API_KEY='<your-gemini-key>' \
  DEEPGRAM_API_KEY='<your-deepgram-key>' \
  JWT_SECRET='<openssl rand -hex 32>' \
  WEB_URL='https://<your-vercel-domain>' \
  API_URL='https://<your-railway-domain>' \
  MCP_PUBLIC_URL='https://<your-railway-domain>/mcp' \
  --service api --skip-deploys

# Deploy the API (Dockerfile runs migrations on boot)
railway up --service api -y --ci

# One-time seed on first deploy: enable SEED_ON_BOOT, deploy, wait for
# "Seed complete" + demo users in the logs, then remove it and redeploy cleanly.
railway variable set SEED_ON_BOOT=1 --service api --skip-deploys
railway up --service api -y --ci
railway variable delete SEED_ON_BOOT --service api --json
railway up --service api -y --ci

# 2) Vercel: web app
vercel login
vercel link                            # link project; set Root Directory = apps/web
printf 'https://<your-railway-domain>\n' | vercel env add API_URL production
printf 'https://<your-railway-domain>\n' | vercel env add API_URL preview
vercel deploy --prod --yes             # run from repo root (linked project) or from apps/web

# 3) Point Railway's WEB_URL at the final Vercel production URL
railway variable set WEB_URL='https://<your-vercel-domain>' --service api
```

If the Postgres service is not named `Postgres`, adjust the `DATABASE_URL` reference to `${{<db-service-name>.DATABASE_URL}}`. The `Dockerfile` and `.dockerignore` at the repo root define the API image; the old Nixpacks config is not needed.

**Live hostnames**

| Service | URL |
| --- | --- |
| Web (Vercel) | `https://twiggy-genie-neon-six.vercel.app` |
| API (Railway) | `https://api-production-62d15048.up.railway.app` |
| MCP | `https://api-production-62d15048.up.railway.app/mcp` |
| Health | `https://api-production-62d15048.up.railway.app/api/health` |

**Repo hygiene checks**

- `.gitignore` excludes `.env`, `.env.local`, `.env.*` (except `.env.example`), `.vercel/`, `.railway/`, `.pgdata/`, `node_modules/`, `artifacts/`, `MVP.md` and other local-only files.
- No secrets, tokens, API keys or `.env` files are tracked in the repository or its history; only `.env.example` with empty placeholders is committed.
- The web app never bundles the API token or model key; the browser only gets an httpOnly session cookie.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` / `pnpm dev:api` / `pnpm dev:web` | Run everything / API only / web only |
| `pnpm build` / `pnpm typecheck` | Turbo build / typechecks for every package |
| `pnpm test` | Unit + integration tests (Vitest) |
| `pnpm db:generate` / `pnpm db:migrate` | Prisma client / deploy migrations |
| `pnpm seed` | Seed catalog from `dataset/twiggy_genie_v1` (idempotent) |
| `pnpm demo:users` | Create the two public demo logins (idempotent) |
| `pnpm eval` | Run the 40-intent evaluation suite; writes `artifacts/evals/latest.{json,md}` |
| `pnpm create:eval-token -- --diet veg --city Bengaluru [--allergens peanut] [--budget 500]` | Mint a fresh eval token and print `{ "token": "..." }` |
| `pnpm reset:demo` | Clear transactional demo data, keep catalog |
| `pnpm start` | Run migrations and start the API (same release steps as the Docker image, without the optional `SEED_ON_BOOT` hook) |

---

## Known limitations

- **Orders are simulated.** Status transitions advance on a timer (`ORDER_SIMULATOR_STEP_SECONDS=20`) and are persisted; no real restaurant, payment processor or delivery partner is contacted.
- **Dataset metadata gaps.** Dataset dishes carry 7 allergens only and lack ingredients, descriptions, "may contain" data and some availability flags. The importer keeps those empty rather than inventing data; the UI states this honestly.
- **Restaurant availability** follows the dataset's open flag by default; wall-clock `open_hours` enforcement is optional (`ENFORCE_OPEN_HOURS=true`).
- **LLM eval coverage.** The deterministic engine passes 40/40 intents; the Gemini engine is configured and verified on a live tool-calling turn, but the full 40-intent LLM eval was not run (one limited LLM case failed the `max_total` assertion).
- **Voice input** requires `DEEPGRAM_API_KEY`; without it the mic explains that voice is not configured and typing still works.
- **Group-order links** are public by code: anyone with the link can add/remove their own dishes while the table is open; only the host can check out and place the order.
- **Weather card** uses Open-Meteo when available; if it cannot load, the card falls back to the local clock.
- **Single API instance assumption** for live SSE updates: the event bus is in-process. Horizontal scaling would move it to Postgres/Redis pub-sub.
- **Seeding** is a one-time deployment step via `SEED_ON_BOOT=1` (then removed and redeployed); it is not run on every normal boot.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — container diagram, data model, request flows, trust boundaries, trade-offs
- [HTTP API](docs/API.md) — every route, payload, error code and rate limit
- [MCP server](docs/MCP.md) — tool contracts, client config, Inspector verification
- [Security & guardrails](docs/SECURITY.md) — auth, prompt injection, confirmation model, privacy
- [Evaluation](docs/EVALUATION.md) — dataset intents, runner, metrics, results
- [Data import](docs/DATA_IMPORT.md) — dataset mapping and validation
- [Web UI & design system](docs/UI.md) — Seoul Street design language and component map

---

## Team / contributors

- **Vaibhav Deep Singh** — [@podiavaibhav](https://github.com/podiavaibhav) — build, backend, agent, frontend, evaluations and deployment.

Built for the Twiggy Genie food-ordering brief. Live demo: **[twiggy-genie-neon-six.vercel.app](https://twiggy-genie-neon-six.vercel.app)**.
