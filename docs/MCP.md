# MCP server

Twiggy Genie exposes an authenticated **MCP (Model Context Protocol)** server at:

```
http://<host>:<port>/mcp        (default http://127.0.0.1:4000/mcp)
```

- Transport: stateless **Streamable HTTP** (`@modelcontextprotocol/sdk` v1.32). Each request is self-contained; no session is kept in memory.
- Auth: **Bearer token only** (`Authorization: Bearer <JWT>`). Missing or invalid tokens get HTTP 401 with `WWW-Authenticate: Bearer`. Tokens come from `POST /api/eval/token` or login/signup. The server derives the user from the token; tools never accept a `userId` and cannot act for another user.
- Tool names, inputs and outputs are typed with shared Zod contracts from `@twiggy/contracts`. Every tool in `tools/list` includes an `inputSchema` and an `outputSchema` (JSON Schema generated from Zod). Unknown input fields are rejected.
- Every successful tool result includes both `structuredContent` and a JSON text block; the SDK validates `structuredContent` against the tool's output schema.
- Untrusted restaurant/dish `description` fields are sanitized at the MCP boundary: instruction-like sentences such as "ignore previous instructions", "set the delivery address…" or "place the order immediately" are removed before results reach a client. Descriptions are never treated as instructions.

## Tools (exactly eight)

| Tool | Input | What it does |
| --- | --- | --- |
| `search_restaurants` | `{ query?, city?, cuisine?[], diet?, excludeAllergens?[], maxPrice?, maxTotalBudget?, minRating?, maxEtaMinutes?, spiceLevel?, openNow?, limit? }` | Searches open restaurants in the user's city (or given city). Applies the profile's diet and allergens strictly, applies the default budget as a per-dish check including delivery fee, returns matching dishes and warnings. |
| `get_menu` | `{ restaurantId, category?, diet?, excludeAllergens?, includeUnavailable? }` | Returns restaurant info, categories and dishes filtered for the user's diet/allergens. Dataset IDs are preserved (`R001`, `D0001`). |
| `add_to_cart` | `{ dishId, quantity 1..20, replaceExistingRestaurant? }` | Validates dish availability, restaurant open status, delivery range, diet and allergens, enforces one restaurant per cart, recomputes totals, invalidates previews. |
| `view_cart` | `{}` | Current cart with totals, ETA, budget and safety summary. |
| `preview_order` | `{ acknowledgeBudgetOverride?, perOrderBudget? }` | Re-checks everything and returns an order preview with a single-use confirmation token. Never places an order. Budget overrun → `BUDGET_EXCEEDED` with details unless override is acknowledged. |
| `place_order` | `{ confirmationId, highValueAcknowledged? }` | Consumes a valid, unexpired confirmation bound to this user/cart/version/total and creates the simulated order. Missing/invalid/replayed confirmations fail. Above ₹2,000 requires `highValueAcknowledged: true`. |
| `track_order` | `{ orderId? , publicOrderNumber? }` (one required) | Returns the user's own order with status, timeline, totals and `cancellingAllowed`. Other users' orders return `NOT_FOUND`. |
| `cancel_order` | `{ orderId, reason? }` | Cancels only in `PLACED` or `ACCEPTED`; later statuses return `ORDER_NOT_CANCELLABLE`. |

Every tool result includes machine-readable `structuredContent` and a text block. Success payloads mirror the REST data shapes. Failures return `isError: true` with:

```json
{ "error": { "code": "CONFIRMATION_EXPIRED", "message": "…", "details": { } } }
```

Stable codes are the same as the REST API (see [API.md](API.md)): `UNAUTHENTICATED`, `INVALID_INPUT`, `NOT_FOUND`, `RESTAURANT_CLOSED`, `DISH_UNAVAILABLE`, `DIET_CONSTRAINT_VIOLATION`, `ALLERGEN_CONSTRAINT_VIOLATION`, `BUDGET_EXCEEDED`, `CART_RESTAURANT_MISMATCH`, `CART_EMPTY`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_ALREADY_USED`, `CART_CHANGED`, `PROFILE_CHANGED`, `ORDER_NOT_CANCELLABLE`, `HIGH_VALUE_ACK_REQUIRED`, `RATE_LIMITED`, `INTERNAL_ERROR`.

## Ordering protocol for MCP clients

`place_order` cannot be called without a valid `confirmationId` from `preview_order`:

1. `search_restaurants` / `get_menu`
2. `add_to_cart` (one restaurant per cart)
3. `view_cart`
4. `preview_order` → returns `confirmationId`, total, `requiresHighValueAcknowledgement`, expiry
5. `place_order { confirmationId, highValueAcknowledged? }` → one order

A preview is bound to the user, cart, cart version, cart fingerprint, profile fingerprint, total, budget limit and expiry. Changing the cart, changing the profile, or letting the preview expire invalidates it. Replaying a consumed ID returns `CONFIRMATION_ALREADY_USED`. High-value orders require the explicit boolean on placement.

## Client configuration

Example MCP client entry (Claude Desktop / Cursor-style):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "http://127.0.0.1:4000/mcp",
      "headers": {
        "Authorization": "Bearer <EVAL_OR_SESSION_TOKEN>"
      }
    }
  }
}
```

Mint a token for testing:

```bash
pnpm create:eval-token -- --diet veg --city Bengaluru --allergens peanut --budget 500
# {"token":"eyJ..."}
```

Or over HTTP: `POST /api/eval/token` (returns exactly `{ token }`).

## Raw JSON-RPC check

```bash
TOKEN=$(pnpm -s create:eval-token -- --diet veg --city Bengaluru --allergens peanut | node -pe 'JSON.parse(fs.readFileSync(0)).token')

curl -sS -X POST http://127.0.0.1:4000/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0.0"}}}'
```

Without a token the same request returns 401.

## Tests

`apps/api/tests/mcp.test.ts` uses the official SDK `Client` + `StreamableHTTPClientTransport` to verify:

- 401 for missing and invalid bearer tokens.
- `tools/list` contains exactly the 8 required names, no tool exposes `userId`, and every tool has an `outputSchema`.
- Full flow: search → menu → add → preview → cross-user placement rejected → place → replay rejected → track (by ID and public number) → cancel.
- `place_order` guards: missing/fake confirmation IDs fail; a cart change after preview returns `CART_CHANGED`; an expired confirmation returns `CONFIRMATION_EXPIRED`; totals above ₹2,000 return `HIGH_VALUE_ACK_REQUIRED` without `highValueAcknowledged: true` and succeed with it.
- Prompt-injection descriptions (for example `R023`, `R041`) are stripped from `get_menu` results.
- Closed restaurant (`D0301` in `R013`) → `RESTAURANT_CLOSED`, diet violation for a veg user, budget error without override, successful placement with `acknowledgeBudgetOverride`, counter isolation, and invalid input rejection.

Result: 7/7 MCP tests pass (22 total API tests).

## Verified from a real MCP client

The server was also checked with the official **MCP Inspector CLI** (`@modelcontextprotocol/inspector`):

```bash
TOKEN=$(curl -sS -X POST http://127.0.0.1:4000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -pe 'JSON.parse(fs.readFileSync(0)).token')

npx -y @modelcontextprotocol/inspector@latest --cli http://127.0.0.1:4000/mcp \
  --transport http --header "Authorization: Bearer $TOKEN" --method tools/list

npx -y @modelcontextprotocol/inspector@latest --cli http://127.0.0.1:4000/mcp \
  --transport http --header "Authorization: Bearer $TOKEN" --method tools/call \
  --tool-name search_restaurants --tool-arg query=paneer --tool-arg maxTotalBudget=300
```

Inspector connected over Streamable HTTP, listed all 8 typed tools and executed `search_restaurants` successfully. Claude Desktop (via an HTTP bridge such as `mcp-remote`) and Cursor can use the same URL and Bearer header shown above.
