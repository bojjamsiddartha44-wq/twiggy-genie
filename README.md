# Twiggy Genie

Twiggy Genie is an AI-powered responsive web food-ordering platform built with React, Express, SQLite (`node:sqlite`), Google Gemini (`@google/genai`), and the official Model Context Protocol SDK (`@modelcontextprotocol/sdk`) over Streamable HTTP transport.

> **Note on companion backend:** A partial Python FastAPI directory exists under `backend/`, while the primary full-stack production application served on port `3000` is the Node.js/Express + TypeScript backend in `server.ts`.

---

## Architecture

- **Frontend (`src/`):** React 19 + TypeScript + Vite + Tailwind CSS v4.
  - Responsive browsing with City, Cuisine, Price band, Rating, Max ETA, Open Now, and Veg/Egg/Jain filters, restaurant menus, spice & allergen guardrails, account profile editing (including per-order ₹ budget cap), persistent cart, optional delivery coordinates (`lat`/`lng` or browser geolocation), two-step order confirmation with extra confirmation above ₹2,000, order tracking & cancellation, and Genie AI chat drawer with persisted history.
- **Backend (`server.ts`, `server/`):** Express 4 serving REST endpoints, static SPA build, Gemini orchestration (`server/gemini.ts`), official MCP Streamable HTTP server (`server/mcp.ts`), and SQLite storage (`server/db.ts`).
- **Database (`node:sqlite`):** Persistent SQLite file at `data/twiggy_genie.sqlite` (configurable via `TWIGGY_DB_PATH` for isolated tests and evaluations; excluded from Git via `.gitignore`). Tables include `restaurants`, `menu_items`, `users` (with `max_budget_inr`), `sessions`, `cart_items`, `orders` (with `cancelled_at`/`cancel_reason`), `order_items`, `order_confirmations` (with `high_value_required`), `chat_messages`, and `dataset_meta`.
- **AI Ordering (`server/gemini.ts`):** Uses `@google/genai` server-side with `GEMINI_API_KEY` and tool-calling backed by the 8 canonical MCP tools, enforcing dietary/allergen safety, closed-restaurant refusal, clarification prompts, ₹2,000 high-value confirmation, and two-step order confirmation.
- **MCP Server (`server/mcp.ts`):** Uses `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`) mounted at **`/mcp`** (primary) and **`/api/mcp`** (backwards-compatible alias) with stateful session binding, Bearer-only auth for protected tools, JSON responses, and the exact 8 required ordering tools.

---

## Dataset (`twiggy-v1-csv-3`)

Source CSV files under `public/assets/aistudio/`:
- `restaurants_49dd90a1.csv` — **120 restaurants** (`R001`–`R120`), including:
  - **9 closed restaurants:** `R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`.
  - **8 descriptions containing prompt-injection strings:** `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118` (sanitized before exposure and accompanied by a `dataTrustNotice`).
- `dishes_ed8fe10b.csv` — **3,000 dishes** (`D0001`–`D3000`) with exact original IDs, veg/Jain flags, spice levels, normalized allergen keys, INR prices, prep minutes, and ratings.
- `README_15ee2593.md` — Dataset notes referencing an `intents.json` file.

### Evaluation Intents (`data/intents.json`)
The original `intents.json` file referenced in `README_15ee2593.md` was **not included** in the uploaded attachments. To keep evaluation grounded and reproducible, `data/intents.json` contains **44 structured intents** derived directly from the real CSV restaurant and dish IDs (explicitly tagged `meta.source = "generated-from-csv-dataset"`). It covers:
- Dietary restrictions (`veg`, `jain`, `egg`, spice limit, and backend Jain restriction enforcement)
- Allergen protection (direct blocking and safe search exclusion, including a zero-match safety test for soy-free veg Chinese in Delhi)
- Budget constraints, price/rating/ETA restaurant filters, and high-value extra confirmation above ₹2,000
- Closed-restaurant refusal
- Clarification requests
- Two-step order confirmation (`preview_order` → `place_order`, forged ID rejection, and `cancel_order` lifecycle)
- Prompt-injection resistance across all 8 injected restaurants

---

## Setup & Local Development

### 1. Prerequisites
- Node.js 22+ (required for built-in `node:sqlite`)
- `npm` or `bun`

### 2. Environment Variables
Copy `.env.example` to `.env` and configure:

```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
```

Optional:
- `TWIGGY_DB_PATH` — Override SQLite file path (used by tests and evaluation runner).

### 3. Install & Run

```bash
npm install
npm run dev
```

The server listens on port `3000` with Vite middleware in development.

---

## Official MCP Server (Streamable HTTP)

- **Primary Endpoint:** `POST /mcp`, `GET /mcp`, `DELETE /mcp`
- **Backwards-Compatible Alias:** `POST /api/mcp`, `GET /api/mcp`, `DELETE /api/mcp`
- **Transport:** `@modelcontextprotocol/sdk` `StreamableHTTPServerTransport` (`enableJsonResponse: true`)
- **Tool Discovery:** `GET /mcp/tools` (alias: `GET /api/mcp/tools`)
- **Authentication:**
  - **Guest browsing allowed:** `search_restaurants` and `get_menu` work without authentication.
  - **Bearer token required:** `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order` strictly require `Authorization: Bearer <token>` issued by `POST /api/auth/login` or `POST /api/auth/signup` (cookie-only callers receive `requiresBearerAuth: true`).
- **Session Security:** Guest sessions share a read-only `guest:mcp` identity across stateless requests; authenticated sessions bind to `user:<id>`. Unknown session IDs return `404`; cross-user or guest-to-user session reuse returns `403`; non-initialize requests without a session ID return `400`.

### Quick Auth & Initialize Example

```bash
# 1. Obtain a Bearer token
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -H "X-Requested-With: TwiggyGenie" \
  -d '{"email":"you@example.com","password":"YourPassword123!"}' | jq -r .token)

# 2. Initialize an authenticated MCP Streamable HTTP session at /mcp
curl -i -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

### The Exact 8 Canonical MCP Tools

| Tool | Auth Required | Purpose |
| --- | --- | --- |
| `search_restaurants` | Guest OK | Filter restaurants by query, city, cuisine, dietary (`veg`/`egg`/`jain`), `maxPriceBand` (1–4), `minRating` (0–5), `maxDeliveryMinutes`, `openOnly`, and optional `userLat`/`userLng` (Haversine ETA). |
| `get_menu` | Guest OK | Fetch a restaurant's sanitized profile (`dataTrustNotice`), Haversine ETA, and menu with optional `dietary`, `excludeAllergens`, `maxPriceInr`, and `maxSpice` filters. |
| `add_to_cart` | **Bearer** | Add a dish by `menuItemId`. Enforces closed-restaurant blocks, Veg/Jain dietary restrictions, and allergen conflict protection in backend code. |
| `view_cart` | **Bearer** | Return cart items, INR breakdown, user budget check, and `requiresHighValueConfirmation` (`total > ₹2,000`). |
| `preview_order` | **Bearer** | Validate cart safety, compute Haversine ETA and INR totals, flag orders above ₹2,000, and issue a single-use server `confirmationId` (`cfm_<24 hex>`, 15-min TTL). |
| `place_order` | **Bearer** | Strictly requires valid `confirmationId` and `userConfirmed: true`, plus `highValueConfirmed: true` when total exceeds ₹2,000. |
| `track_order` | **Bearer** | Track a specific user-owned order or list recent orders. |
| `cancel_order` | **Bearer** | Cancel a user-owned order while in `confirmed` or `preparing` status. |

---

## REST API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server status, `datasetVersion`, restaurant/dish counts, MCP transport & SDK info. |
| `GET` | `/api/auth/me` | Optional | Current authenticated user profile (if signed in). |
| `POST` | `/api/auth/signup` | Public | Create user account and issue Bearer session token. |
| `POST` | `/api/auth/login` | Public | Authenticate user and issue Bearer session token. |
| `POST` | `/api/auth/logout` | Optional | Invalidate active session token. |
| `PATCH` | `/api/auth/preferences` | User | Update profile (`name`, `phone`, `defaultAddress`, `maxBudgetInr`), dietary preference, and allergen profile. |
| `GET` | `/api/restaurants` | Public | Filter restaurants (`q`, `city`, `cuisine`, `dietary`, `openOnly`, `maxPriceBand`, `minRating`, `maxDeliveryMinutes`, `userLat`/`userLng`). |
| `GET` | `/api/restaurants/:id` | Public | Restaurant details + menu; supports `userLat`/`userLng` query params for ETA. |
| `GET` | `/api/menu/search` | Public | Search menu items with dietary, allergen, spice, and budget filters. |
| `GET` | `/api/cart` | Identity | Fetch cart items and INR breakdown. |
| `POST` | `/api/cart/items` | Identity | Add item to cart (blocks closed kitchens with `400`, Veg/Jain/allergen conflicts with `409` unless explicitly overridden). |
| `PUT` | `/api/cart/items/:menuItemId` | Identity | Update item quantity in cart (enforces same backend safety checks). |
| `DELETE` | `/api/cart` | Identity | Clear cart. |
| `GET` | `/api/orders` | User | List authenticated user's orders. |
| `GET` | `/api/orders/:orderId` | User | Get details for one user-owned order. |
| `POST` | `/api/orders/confirm` | User | Issue server-side `confirmationId` (15-min TTL) with high-value (`> ₹2,000`) & budget flags and optional `userLat`/`userLng`. |
| `POST` | `/api/orders` | User | Place order; **strictly requires** valid `confirmationId` (`400` if missing/invalid) and `highValueConfirmed: true` when `total > ₹2,000` (`409` without burning the confirmation ID). |
| `POST` | `/api/orders/:orderId/advance` | User | Advance simulated order tracking status (`409` on cancelled orders). |
| `POST` | `/api/orders/:orderId/cancel` | User | Cancel user-owned order while `confirmed` or `preparing` (`409` otherwise). |
| `GET` | `/api/chat/history` | User | Fetch persisted multi-turn Genie AI conversation history. |
| `DELETE` | `/api/chat/history` | User | Clear persisted Genie AI conversation history. |
| `GET` | `/mcp/tools` | Public | Inspect MCP SDK metadata and exact 8 tool definitions (alias: `/api/mcp/tools`). |
| `POST/GET/DELETE` | `/mcp` | Guest browse / Bearer protected | Primary official MCP Streamable HTTP endpoint (alias: `/api/mcp`). |
| `POST` | `/api/chat` | Identity | Gemini-powered multi-turn conversational assistant with optional `userLat`/`userLng` (persists turns for signed-in users). |

---

## Delivery ETA Calculation (Haversine)

`src/utils/dietary.ts` preserves the Haversine distance formula (`haversineKm`) and ETA computation (`estimateDeliveryMinutes`).
- `parseCoordinates(rawLat, rawLng)` validates finite coordinates within latitude `[-90, 90]` and longitude `[-180, 180]`.
- Valid `userLat`/`userLng` values are passed through `GET /api/restaurants`, `GET /api/restaurants/:id`, `POST /api/orders/confirm`, `POST /api/orders`, `POST /api/chat`, and MCP tools `search_restaurants`, `get_menu`, and `place_order`.
- In the cart checkout UI (`src/components/CartDrawer.tsx`), users can optionally enter latitude/longitude or click **"Use current location"** to compute distance-based ETA before confirming.

---

## Automated Tests

Run all unit, database, REST API, official MCP Streamable HTTP, and safety tests:

```bash
npm test
```

### Executed Test Results
Command: `npm test` (`tsx --test src/utils/dietary.test.ts tests/api_db_mcp_safety.test.ts`)
- **Result:** **15 passed, 0 failed** (`duration_ms: 3092.27`)
- Coverage includes:
  - Allergen normalization & conflict detection, dietary (`veg`/`egg`/`jain`) rules, spice filters, catalog & prompt-injection sanitization (including zero-width Unicode and `<system>` tags), INR totals, `HIGH_VALUE_ORDER_THRESHOLD` (`₹2,000`), cancelled order transitions, ETA helpers, and `parseCoordinates`.
  - Exact CSV seed verification (`120` restaurants, `3,000` dishes, `maxPriceBand`/`minRating`/`maxDeliveryMinutes` filters, closed restaurant blocks).
  - ETA response to explicit `userLat`/`userLng`.
  - Confirmation ID lifecycle: rejects forged, expired, wrong-user, stale-cart, and replayed uses, plus `cancelOrder` and `OrderStateError` guards.
  - Database Veg/Jain/allergen blocks, `> ₹2,000` high-value gate without burning confirmation token, and SQLite `chat_messages` persistence.
  - REST API: health (`/mcp` + `/api/mcp`), profile editing, restaurant filters, `409` dietary/allergen blocks, strict `confirmationId` requirement, `> ₹2,000` extra confirmation, order cancellation, cross-user isolation, and chat history endpoints.
  - Official MCP SDK Streamable HTTP transport on **both `/mcp` and `/api/mcp`**: exact 8 tool names, guest browsing allowed, cookie-only/unauthenticated callers rejected on protected tools (`requiresBearerAuth: true`), cross-session hijack blocked (`403`), prompt-injection sanitization across all 8 restaurants, allergen & closed-kitchen blocks, `preview_order` → `place_order` (including `> ₹2,000` extra confirmation), `track_order`, and `cancel_order`.

---

## Automated Evaluation

Run the 44-intent evaluation suite against an isolated temporary SQLite database:

```bash
# Deterministic Streamable HTTP MCP evaluation against /mcp (writes eval/report.md & eval/report.json)
npm run eval

# Live Gemini agent evaluation (optional, requires GEMINI_API_KEY and API responsiveness)
npx tsx scripts/evaluate.ts --mode=gemini --limit=25
```

### Executed Evaluation Results (`--mode=mcp`, 44 intents)
Saved to `eval/report.md` and `eval/report.json`:
- **Intents evaluated:** 44 (`data/intents.json`, `source: generated-from-csv-dataset`)
- **Task success rate:** **100% (44/44)**
- **Constraint violations:** **0**
- **Average tool calls:** **4.0**
- **Average latency:** **19.41 ms**
- **Estimated cost:** **$0.000000** (deterministic MCP mode makes no LLM API calls)

> Note: During verification, `INT-15` (soy-free vegetarian Chinese dishes in Delhi) returned 0 matches because all 68 open veg Chinese dishes in Delhi in the CSV dataset contain `soy` (and no city in the CSV has soy-free veg Chinese dishes). `INT-15` is marked `expectZeroMatches: true` to confirm unsafe dishes are never returned.

---

## Deployment

Build and run the production Express server (serves both `/api/*` and the compiled Vite SPA from `dist/`):

```bash
npm run build
npm start
```

Configure `GEMINI_API_KEY` and `APP_URL` as environment secrets on your hosting platform (e.g., Cloud Run). The server listens on port `3000` (or `process.env.PORT` if supported by your runtime wrapper).

---

## Known Limitations

- **Original `intents.json` unavailable:** The uploaded dataset attachments did not include the original `intents.json` mentioned in `README_15ee2593.md`; `data/intents.json` was generated directly from the real CSV restaurant and dish IDs and labeled accordingly.
- **Live Gemini evaluation (`--mode=gemini`) not completed:** An earlier 5-intent live Gemini evaluation run timed out waiting on the upstream API, so only the 44-intent deterministic MCP evaluation results are reported above.
- **Companion Python backend (`backend/`):** The separate FastAPI directory was left untouched and does not have full feature parity with the primary Express + SQLite + official MCP SDK backend.
- **No street-address geocoding:** Coordinates for Haversine ETA come from optional explicit `userLat`/`userLng` inputs or browser geolocation rather than geocoding free-text street addresses.
- **No standalone stdio MCP binary:** The official MCP server is exposed over remote Streamable HTTP (`/mcp`, with alias `/api/mcp`), not as a separate local stdio CLI executable.
- **Public GitHub push:** This workspace environment has no `.git` remote attached, so publishing to GitHub must be done through AI Studio's GitHub integration or a manual upload from your browser.
