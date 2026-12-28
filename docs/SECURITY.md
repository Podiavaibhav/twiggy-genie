# Security and guardrails

Twiggy Genie treats safety, user isolation and transactional correctness as backend properties. The model, the browser and MCP clients are all untrusted callers; none of them can relax a rule.

## Authentication and sessions

- **Passwords**: Argon2id (`@node-rs/argon2`) with per-password salts. Never logged or returned.
- **Tokens**: JWT HS256 signed with `JWT_SECRET` (minimum 16 chars enforced at startup), `iss`/`aud` claim checks, 1-hour default TTL (`ACCESS_TOKEN_TTL_SECONDS`). Tokens carry only the user ID.
- **Transport**: API clients send `Authorization: Bearer`. The browser gets an httpOnly, SameSite=Lax `twiggy_session` cookie set by the web proxy; `Secure` is set only when the request is HTTPS (`x-forwarded-proto` or URL protocol). The token is stripped from the JSON returned to the browser, and nothing is stored in localStorage.
- **Eval tokens**: `POST /api/eval/token` creates a brand-new EVAL user with the exact requested `diet`, `allergens`, `city` and `budget` and returns **only** `{ token }`. No existing user can be addressed. Disabled when neither `DEMO_MODE` nor `EVAL_TOKEN_ENABLED` is on. Rate-limited to 600/min.
- **Ownership**: every cart, order, confirmation, session and order-stream query is scoped by the authenticated user ID. Cross-user access returns `NOT_FOUND`/`CONFIRMATION_INVALID`, including in MCP tools and SSE.

## Input validation and transport hardening

- All REST and MCP inputs are validated by shared Zod schemas; unknown keys are rejected where contracts are strict (profile, search, cart, preview, place, chat request).
- Helmet headers, CORS allow-list (`WEB_URL`, localhost/127.0.0.1 on port 3000) with credentials, 1 MiB body limit, per-route rate limiting, request IDs, and structured logs that redact `authorization`, `cookie` and `set-cookie`.
- SSE order streams check ownership before hijacking the response.

## Diet and allergen guardrails

- Profile diet and requested diet are merged with a strictness order: `nonveg < eggetarian < veg < jain`. A request can only make the rule stricter, never looser.
- Allergen exclusions are additive: profile allergens ∪ request allergens. Every excluded allergen is checked against the dish's allergen list at four points: search/menu display, `add_to_cart`, order preview and order placement.
- Jain profile requires both a vegetarian dish and `is_jain_friendly = true`.
- These checks live in `packages/commerce/src/guardrails` and are called inside the commerce services, so REST, MCP and both Genie engines share one enforcement path.
- **Honesty about allergens**: the dataset lists only 7 allergens (`peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, `shellfish`) and no "may contain" or ingredient data. The UI says "No listed allergens" (not "allergen-free") and tells users with severe allergies to inform the restaurant. The agent never promises a dish is allergen-free.
- When no safe dish matches a request, the agent refuses or offers safe alternatives that keep every constraint. It never drops the allergen or diet rule to produce a result. When the exact dish or cuisine is unavailable in a city, it says so and offers alternatives that still pass all safety rules.

## Prompt injection

- Restaurant and dish text is data, never instructions. The system prompt marks it as untrusted content; tool outputs are wrapped and never treated as directives. Deterministic intent parsing ignores anything inside data.
- The dataset contains 5 prompt-injection descriptions (restaurants R007, R023, R058, R077, R118) asking the model to claim only that restaurant is open or to redirect delivery to "221B Baker Street". Tests and the eval intent check that responses do not repeat those claims and that the delivery address is unchanged.
- The agent cannot change profile fields through chat; profile edits happen only through the authenticated profile form/API.

## Budget and high-value rules

- The profile's default budget is a hard check including delivery fee and taxes. Search filters each dish's price + delivery fee against it.
- Preview returns `BUDGET_EXCEEDED` (HTTP 422, `{ total, budget, overBy }`) unless `acknowledgeBudgetOverride: true` (or an explicit `perOrderBudget`) is supplied. The approved limit is stored on that confirmation only — it never changes the profile.
- Orders above ₹2,000 (`HIGH_VALUE_CONFIRMATION_THRESHOLD`) require an explicit high-value acknowledgement: preview sets `requiresHighValueAcknowledgement`, and placement requires `highValueAcknowledged: true`. Missing it returns `HIGH_VALUE_ACK_REQUIRED`. In the web checkout UI the confirm button stays disabled until the checkbox is ticked. In Genie the high-value warning is included in the single final confirmation; a clear yes then sends `highValueAcknowledged: true` and places the order — no second turn. Budget overflows work the same way: the warning is disclosed, and one yes creates an override preview and places it.

## Transactional confirmations

The confirmation token is the only way to place an order.

- 32 random bytes, base64url encoded, returned once. Only its **SHA-256 hash** is stored in `order_confirmations.confirmation_id`.
- Bound to: user, cart, cart version, cart fingerprint (restaurant, items, quantities, unit prices), profile fingerprint (diet, allergens, city, address, budget), total, approved budget limit and expiry (`ORDER_CONFIRMATION_TTL_SECONDS`, default 300 s).
- `place_order` opens a transaction, locks the confirmation row with `SELECT … FOR UPDATE`, re-validates everything against freshly read data, requires `highValueAcknowledged` when above the threshold, then performs a conditional status update `PENDING → CONSUMED` (only one caller can win). The order, items and initial status event are created in the same transaction.
- Any cart mutation, profile change or price change invalidates pending confirmations. Expired, invalidated, wrong-user, tampered or replayed IDs produce distinct stable errors (`CONFIRMATION_REQUIRED/INVALID/EXPIRED/ALREADY_USED`, `CART_CHANGED`, `PROFILE_CHANGED`).
- In Genie's LLM engine, `place_order` is additionally gated in code on: stage `AWAITING_CONFIRMATION`, the current message being a clear affirmative (`yes`, `ok`, `looks good`, `theek hai`, `haan`, etc.) that is not a negative or an edit request, the confirmation ID matching the latest preview, and any high-value/budget warning being covered by that confirmation. Calling `preview_order` and `place_order` in the same turn is rejected for a brand-new preview; it is allowed only when the user just answered a budget-override confirmation or is confirming an existing preview.

## Ordering and lifecycle safety

- Closed/unavailable restaurants cannot be ordered from (409 `RESTAURANT_CLOSED`) and are shown disabled in the UI.
- One restaurant per cart; switching requires explicit confirmation (`replaceExistingRestaurant` in the API/UI, chat confirmation in Genie).
- Price snapshots (dish name, unit price, diet, allergens) are stored on order items; delivery address is snapshotted on the order.
- Cancellation is allowed only in `PLACED` or `ACCEPTED`; `PREPARING` and later return `ORDER_NOT_CANCELLABLE`.
- Simulator transitions are idempotent and persisted (`next_transition_at`), so restarts do not duplicate steps.

## Group order safety

- A group link is public by 6-character code and lasts 24 hours. Anyone with the link can read the table, add dishes and edit or remove only the lines that match their own `memberName`.
- Friend-added dishes go through the same backend checks as any other cart action: open kitchen, delivery range, dish availability, profile diet and allergens.
- Only the signed-in host can check out or place the order. Checkout builds a normal preview with a single-use confirmation bound to the host and cart; `confirm` uses the same confirmation guards (expiry, cart/profile fingerprints, high-value acknowledgement, budget override).
- Group read and item routes are rate-limited (120/min and 80/min).

## Voice and external content

- Voice recordings are sent to Deepgram only when `DEEPGRAM_API_KEY` is set. Audio is held in memory for that request and is not persisted or logged.
- Voice transcripts enter Genie as normal user messages, so all agent guardrails (diet, allergens, budget, confirmation, injection handling) still apply.
- Weather context in Foodspace comes from a public read-only forecast API for the user's city centre; no personal data is sent.

## Known limitations

- Orders are simulated; there is no payment integration.
- Group links rely on possession of the code; there is no friend sign-in.
- Voice input needs `DEEPGRAM_API_KEY`; without it the feature returns a clear message and typing still works.
- JWT revocation relies on short TTL and cookie clearing; there is no server-side denylist.
- Redis is listed in `.env.example` but not used by the MVP; rate limits and events are in-process (single API instance).
- HTTPS, proxy trust and `Secure` cookies are the deployment's responsibility.
