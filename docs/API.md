# HTTP API

Base URL: `http://127.0.0.1:4000` (configurable with `PORT`, `HOST`).

- Successful responses use `{ "data": ..., "meta": {} }` unless noted. The evaluation token endpoint is the only exception: it returns exactly `{ "token": "..." }`.
- Errors use `{ "error": { "code", "message", "details"? } }`.
- Auth: `Authorization: Bearer <JWT>` for API clients, or the httpOnly `twiggy_session` cookie set by `/api/auth/login` and `/api/auth/signup`. The web app proxies through `/api/backend/*` so the browser never holds the token.
- All amounts in JSON are integer rupees; storage uses integer paise.

## Error codes

`UNAUTHENTICATED` 401 · `INVALID_INPUT` 400 · `NOT_FOUND` 404 · `RESTAURANT_CLOSED` 409 · `OUT_OF_DELIVERY_RANGE` 409 · `DISH_UNAVAILABLE` 409 · `DIET_CONSTRAINT_VIOLATION` 422 · `ALLERGEN_CONSTRAINT_VIOLATION` 422 · `BUDGET_EXCEEDED` 422 · `CART_RESTAURANT_MISMATCH` 409 · `CART_EMPTY` 400 · `CONFIRMATION_REQUIRED` 400 · `CONFIRMATION_INVALID` 400 · `CONFIRMATION_EXPIRED` 410 · `CONFIRMATION_ALREADY_USED` 409 · `CART_CHANGED` 409 · `PROFILE_CHANGED` 409 · `ORDER_NOT_CANCELLABLE` 409 · `HIGH_VALUE_ACK_REQUIRED` 409 · `INVALID_CREDENTIALS` 401 · `EMAIL_TAKEN` 409 · `RATE_LIMITED` 429 · `FORBIDDEN` 403 · `INTERNAL_ERROR` 500.

`HIGH_VALUE_ACK_REQUIRED` is Twiggy-specific: orders above ₹2,000 (`HIGH_VALUE_CONFIRMATION_THRESHOLD`) must be placed with `highValueAcknowledged: true`.

## Health, metadata and public content

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/health` | none | `{ data: { status, database, service, time } }` |
| GET | `/api/meta` | none | `{ demoMode, evalTokenEnabled, highValueThreshold, confirmationTtlSeconds }` |
| GET | `/api/featured` | none | Up to 6 open restaurants (spread across cities) for the landing page; no user data |

## Auth and profile

| Method | Path | Auth | Body / notes |
| --- | --- | --- | --- |
| POST | `/api/eval/token` | none | `{ diet, city, allergens?, budget? }` → **strictly** `{ token }`. Creates a fresh EVAL user every call. `diet` ∈ `veg`, `nonveg`, `jain`, `eggetarian`; `allergens` default `[]`, `budget` default `500`. Rate limit 600/min. 404 when disabled. |
| POST | `/api/auth/signup` | none | `{ name, email, password, city?, address?, diet?, allergens?, budget?, phone?, preferredSpiceLevel? }` → `{ user, profile, token }` + `Set-Cookie twiggy_session` |
| POST | `/api/auth/login` | none | `{ email, password }` → same shape; invalid credentials 401 |
| POST | `/api/auth/logout` | optional | Clears the API cookie, `{ success: true }` |
| GET | `/api/auth/me` | Bearer | `{ id, email, name, phone, authType, createdAt }` |
| GET | `/api/profile` | Bearer | Profile with diet, allergens, city, address, lat/lng, budget, preferredSpiceLevel |
| PATCH | `/api/profile` | Bearer | Any subset of `{ name, phone, city, address, landmark, postalCode, latitude, longitude, diet, allergens, budget, preferredSpiceLevel }` (strict). Changing city recentres coordinates. Invalidates all pending previews. |

Example eval token:

```bash
curl -sS -X POST http://127.0.0.1:4000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"eyJ..."}
```

## Discovery and menus

All require Bearer auth.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/restaurants` | Query: `query`, `city`, `cuisine`, `diet`, `allergens` (CSV), `maxPrice`, `minRating`, `maxEta`, `openNow=false`, `sort=relevance\|rating\|eta\|price`, `limit≤20`. Applies the user's diet/allergens plus the default budget to each dish including delivery fee. Returns `{ restaurants, count, appliedConstraints, excludedCount }`; each restaurant includes `matchingDishes`, ETA, delivery fee, open flag and matched constraints. Closed kitchens are hidden unless `openNow=false`. |
| POST | `/api/commerce/search` | JSON mirror of the above: `{ query?, city?, cuisine?[], diet?, excludeAllergens?[], maxPrice?, maxTotalBudget?, minRating?, maxEtaMinutes?, spiceLevel?, openNow?, limit? }` |
| GET | `/api/restaurants/:restaurantId` | Menu plus `orderability: { orderable, isOpen, reasons[] }` |
| GET | `/api/restaurants/:restaurantId/menu` | Query: `category`, `diet`, `excludeAllergens`, `includeUnavailable=true`. Dishes are filtered by the user's diet/allergens; returns `restaurant`, `categories`, `dishes`, `appliedConstraints`. |
| GET | `/api/dishes/:dishId` | Dish detail with ETA breakdown, safety result and `orderable` |

Diet merging is strict: a requested diet can only tighten the profile diet (`veg` < `jain`, `nonveg` < `eggetarian`, …). Allergen exclusions are additive.

## Cart

Cart is per-user and holds dishes from one restaurant. Every mutation re-checks safety, recomputes totals server-side, bumps `version` and invalidates pending previews. Responses use the cart shape:

```json
{
  "cartId": "uuid|null", "version": 3,
  "restaurant": { "restaurantId": "R001", "name": "Chaat Hub 1", "city": "Bengaluru" },
  "items": [{ "itemId": "uuid", "dishId": "D0001", "name": "Mysore Masala Dosa", "quantity": 1, "unitPrice": 343, "lineTotal": 343, "diet": "veg", "allergens": [], "imageUrl": "...", "isAvailable": true }],
  "subtotal": 343, "deliveryFee": 29, "taxes": 0, "total": 372, "currency": "INR",
  "etaMinutes": 25, "etaBreakdown": { "prepMinutes": 10, "distanceKm": 1.2, "travelMinutes": 4, "dispatchBufferMinutes": 0, "etaMinutes": 25, "isEstimate": false },
  "budget": 500,
  "safety": { "dietValid": true, "allergensValid": true, "restaurantOpen": true, "budgetValid": true, "issues": [] },
  "isEmpty": false
}
```

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| GET | `/api/cart` | — | Current cart (or empty cart view) |
| POST | `/api/cart/items` | `{ dishId, quantity 1..20, replaceExistingRestaurant? }` | 409 `CART_RESTAURANT_MISMATCH` when another restaurant's items exist; 409 `RESTAURANT_CLOSED`/`DISH_UNAVAILABLE`; 422 `DIET_CONSTRAINT_VIOLATION`/`ALLERGEN_CONSTRAINT_VIOLATION` |
| PATCH | `/api/cart/items/:itemId` | `{ quantity 1..20 }` | Ownership checked |
| DELETE | `/api/cart/items/:itemId` | — | Removes item; empty cart clears restaurant |
| DELETE | `/api/cart` | — | Clears cart and invalidates previews |

## Orders

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/api/orders/preview` | `{ acknowledgeBudgetOverride?, perOrderBudget?, cartId? }` | Returns a preview + single-use confirmation token; **never places an order** (`committed: false`). 422 `BUDGET_EXCEEDED` with `{ total, budget, overBy }`. Preview includes items, totals, ETA breakdown, delivery address, `safety`, `requiresHighValueAcknowledgement`, `highValueThreshold`, `expiresAt`, `confirmationId`. |
| POST | `/api/orders/place` | `{ confirmationId, highValueAcknowledged? }` | Consumes the confirmation in a locked transaction and creates the order. Replays → `CONFIRMATION_ALREADY_USED`; tampering/staleness → `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CART_CHANGED`, `PROFILE_CHANGED`; above threshold without ack → `HIGH_VALUE_ACK_REQUIRED`. |
| GET | `/api/orders` | — | Query `status?`, `limit≤50`. Own orders only: `{ orders, count }` |
| GET | `/api/orders/:orderId` | — | Own order with items, totals, address snapshot, timeline and `cancellingAllowed`. Other users' IDs return 404. |
| POST | `/api/orders/:orderId/cancel` | `{ reason? }` | Only `PLACED` or `ACCEPTED`; else 409 `ORDER_NOT_CANCELLABLE` |
| GET | `/api/orders/:orderId/events` | — | SSE stream (`event: order`) with the current order on connect and on each transition; 15 s heartbeat. Ownership checked before opening. |

Order shape highlights: `orderId`, `publicOrderNumber` (`TG-YYMMDD-XXXXXXXX`), restaurant, `status`, items (snapshot diet/allergens), `deliveryAddress`, subtotal/delivery/taxes/total, `estimatedDeliveryMinutes`, timestamps, `isSimulated: true`, `cancellingAllowed`, `timeline[]` of `{ fromStatus, toStatus, message, createdAt }`.

## Genie

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/api/agent/chat` | `{ message 1..2000, sessionId?, engine?: "auto"\|"llm"\|"deterministic" }` | Streams NDJSON (`application/x-ndjson`), one event per line. Rate limit 120/min. |
| GET | `/api/agent/moment` | — | Time and place context for Foodspace: `partOfDay`, ISR date/time, city and optional live weather (`temperatureC`, `feelsLikeC`, `condition`, `precipitationMm`, `isDay`). |
| GET | `/api/agent/memory` | — | Taste memory for the signed-in user: `summary`, `usualOrder` (latest non-cancelled order), `favoriteDishes`, `mentionedCravings`, `conversationCount`. |
| GET | `/api/agent/sessions/:sessionKey` | — | Own session `{ sessionId, state, messages[] }` for restoring the thread |

NDJSON events: `session`, `state`, `tool-call`, `tool-result`, `card` (`recommendations`, `clarification`, `cart`, `cart-preview`, `order-success`, `order-status`), `text-delta`, `done` (final message, stage, preview summary), `error`. The stream always ends with `done` or `error`.

```bash
TOKEN=$(curl -sS -X POST http://127.0.0.1:4000/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru"}' | node -pe 'JSON.parse(fs.readFileSync(0)).token')
curl -sS -N -X POST http://127.0.0.1:4000/api/agent/chat \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"message":"order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"}'
```

Conversation pattern the agent understands: state an order → Genie picks a safe match, adds it, and shows one preview with a single yes/no confirmation → `yes` (or `ok`, `looks good`, `theek hai`, `haan`) places it. Discovery (`show me`, `recommend`, `kya khaun`) stays recommendation-only until you pick a dish. Budget overrides, high-value warnings, restaurant switches and cancellations follow the same explicit-consent rules inside that one confirmation.

## Voice

Requires Bearer auth. Audio is sent to Deepgram (`language=multi` for English, Hindi and Hinglish) and is not stored by the API.

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| GET | `/api/voice/status` | — | `{ configured, provider, model }`. `configured` is false when `DEEPGRAM_API_KEY` is unset. |
| POST | `/api/voice/transcribe` | `{ audioBase64, mimeType }` | Returns `{ transcript }`. Body limit 9 MiB, decoded audio limit 7 MiB (about 60 s). Rate limit 20/min. 503 `INTERNAL_ERROR` when voice is not configured; 502 `INTERNAL_ERROR` when Deepgram fails. |

## Group orders

A group order is a shared table for one open kitchen. The share link (`/group/<code>`) is public by code; the code stays open for 24 hours. `memberName` identifies a friend's own items; only the host (the signed-in creator) can check out and place the order.

| Method | Path | Auth | Body / notes |
| --- | --- | --- | --- |
| POST | `/api/group-orders` | Bearer | `{ restaurantId }` → group order with `code`, `shareUrl`, `restaurant`, `status: OPEN` |
| GET | `/api/group-orders` | Bearer | Host's recent group orders: `{ groups, count }` |
| GET | `/api/group-orders/:code` | none (optional Bearer) | Shared table view: restaurant, profile-safe menu, members, items, totals and host flag. 120/min. |
| POST | `/api/group-orders/:code/items` | none | `{ memberName, dishId, quantity 1..20 }` — adds a dish for that friend after the same diet/allergen/open/delivery checks. 80/min. |
| PATCH | `/api/group-orders/:code/items/:itemId` | none | `{ memberName, quantity 1..20 }` — owner only. 80/min. |
| DELETE | `/api/group-orders/:code/items/:itemId` | none | `{ memberName }` — owner only. 80/min. |
| POST | `/api/group-orders/:code/checkout` | Bearer (host) | `{ acknowledgeBudgetOverride? }` → builds the host cart from the table and returns a normal order preview with a single-use confirmation ID. |
| POST | `/api/group-orders/:code/confirm` | Bearer (host) | `{ confirmationId, highValueAcknowledged? }` → places the order with the same confirmation guards as `/api/orders/place`. |

## Rate limits and limits

| Route | Limit |
| --- | --- |
| `POST /api/eval/token` | 600 / minute |
| `POST /api/auth/signup`, `POST /api/auth/login` | 30 / minute |
| `POST /api/agent/chat` | 120 / minute |
| `POST /api/orders/place` | 60 / minute |
| `GET /api/group-orders/:code` | 120 / minute |
| `POST/PATCH/DELETE /api/group-orders/:code/items*` | 80 / minute |
| `POST /api/voice/transcribe` | 20 / minute |

Request body limit is 1 MiB (9 MiB for voice). 429 responses use code `RATE_LIMITED`.
