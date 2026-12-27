# Web UI and design system

The web app (`apps/web`) is a Next.js 15 App Router application. It uses Tailwind CSS, Radix primitives for dialogs and sheets, and Framer Motion on the landing page only. All other screens use small CSS transitions.

## Screens

| Route | Screen | Notes |
| --- | --- | --- |
| `/` | Landing | Public. Hero, how Genie works, safety rules, cuisines, featured kitchens. |
| `/login`, `/signup` | Auth | Email and password. Signup also collects city, diet, allergens and budget. |
| `/order` | Discover | Merged former Discover and Restaurants tabs. Search, cuisine chips, filters, kitchen cards with safe dish matches. |
| `/discover`, `/restaurants` | Redirects | Send the browser to `/order`. |
| `/restaurants/[id]` | Kitchen menu | Categories, diet and allergen badges, add to cart with a switch-kitchen prompt. |
| `/genie` | Genie workspace | Three columns on desktop: chat, activity trace, cart. Voice input, Hinglish, suggestion chips. |
| `/foodspace` | My Foodspace | Time and weather greeting, picks that follow clock and weather, group orders, usual order and taste memory. |
| `/group/[code]` | Group order | Public share link. Friends add their dishes; the host checks out with a preview and a confirmation. |
| `/orders` | Orders | Past orders for the signed-in user. |
| `/orders/[id]` | Order tracker | Live SSE updates with a slow poll fallback; cancel while allowed. |
| `/profile` | Profile | Diet, allergens, city, address, budget, spice level. Changes invalidate pending previews. |

## Layout and navigation

`AppShell` (used by every screen inside the `(app)` route group) shows the top bar: brand, nav tabs, city chip, cart button with count, profile avatar and logout. Tabs are **Discover**, **Genie**, **My Foodspace** and **Orders**. Below desktop width the nav scrolls horizontally and the cart and Genie activity open as sheets.

The web app never sees the API token. It calls `/api/backend/*`, and the proxy turns the httpOnly `twiggy_session` cookie into a Bearer header.

## Brand and tokens

Tokens live in `apps/web/styles/tokens.css` and are mapped in `tailwind.config.ts`:

- Background `#0c0b0b`, elevated `#151311`, soft `#1c1916`.
- Cream `#efe3cf`, cream strong `#f7eddf`.
- Bronze accent `#b9803a`; muted tones `#958a80` and `#b4a99d`.
- Status tones: success `#7d9b75`, warning `#d4a45f`, danger `#c97868`.
- Fonts: Gelasio (editorial serif) for display and headings; Inter for UI text; loaded with `next/font`.

Bronze is reserved for the primary action, the active selection and key figures. Status is never shown by colour alone; badges and pills always carry text.

## Unslop pass

The app screens (Discover, Genie, My Foodspace, Orders, tracking, profile, kitchen menu, group order, cart drawer and landing) follow a restrained editorial direction. The login and signup pages keep their original styling.

All restyle rules are scoped under the `.tg-app` class. Screens outside `AppShell` (landing, group order, portals in `overlays.tsx`) add `.tg-app` on their root element. The login and signup pages do not use `.tg-app`, so shared class names in `globals.css` do not change them.

The pass removes or disables:

- Decorative background blobs, grain dots, shimmer text, floating elements, rain, rings, marquees, sparkle icons and glow shadows.
- Uppercase tracked labels; `.tg-eyebrow` is sentence case at 12px.
- Italic display text in app screens.
- Image zoom and card lift on hover.

It tightens radii (`--radius-md: 10px`, `--radius-lg: 14px`, `--radius-panel: 16px`), softens border strength (10% / 22%) and shortens entrance motion (`.tg-rise` 0.4 s, `.tg-pop` 0.2 s). Buttons get a small press scale instead of a hover lift.

## Motion

Motion is small, purposeful and skippable:

- `.tg-rise` and `.tg-pop` for card and section entrance, with short delays per item.
- The Discover hero has a **live search panel**: a serif word cycles slowly through `dosa`, `biryani`, `paneer` and `chaat`, shows the user's diet, allergen and budget rules, and a hairline bronze bar scans once every three seconds.
- The order tracker and Genie order cards update live over SSE.

Every CSS animation and transition is disabled under `prefers-reduced-motion: reduce` (the Discover panel shows only its first word and a static bar). Framer Motion on the landing page checks `useReducedMotion`.

## Components

| Path | Role |
| --- | --- |
| `components/shell/AppShell.tsx` | Top bar, nav, session chrome |
| `components/ui.tsx` | `Button`, `Badge`, `DietBadge`, `StatusPill`, `Rating`, `FoodImage`, `Skeleton`, `EmptyState`, `InlineNote` |
| `components/overlays.tsx` | Radix `Modal` and `SideSheet` (cart drawer, Genie activity) |
| `components/discovery/DiscoveryView.tsx` | Discover search, filters, hero live search panel, kitchen cards |
| `components/foodspace/FoodspaceView.tsx` | Greeting, weather card, picks, group orders, usual order |
| `components/genie/*` | Chat workspace, streaming NDJSON client, tool trace, structured cards, markdown |
| `components/group/GroupOrderClient.tsx` | Public group order table and host checkout |
| `components/cart/*` | Cart state, cart panel, checkout preview and confirmation |
| `components/orders/OrderTracker.tsx` | Live order timeline and cancel |
| `components/restaurant/RestaurantMenu.tsx` | Menu list and dish detail |
| `components/profile/ProfileForm.tsx` | Profile editing |
| `components/landing/Landing.tsx` | Public landing page |

## Accessibility

- Radix dialogs and sheets manage focus; dialogs have titles and close buttons.
- Focus rings use the bronze accent (`:focus-visible`).
- Search results, cart updates and toasts use `aria-live` or `role="status"`.
- Icon-only buttons have `aria-label`.
- The Discover hero live search panel is decorative and marked `aria-hidden`; its facts repeat in the profile strip below.
