# Mr. Creamo — wholesale ordering

Arabic RTL wholesale ice-cream storefront: shops sign in and submit orders directly to Telegram. Includes an admin dashboard for orders and products; WhatsApp remains available for inquiries.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port supplied by the environment; 8080 locally)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required production env: `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID`. The host must provide `PORT`; the static storefront build needs `VITE_CLERK_PUBLISHABLE_KEY`.
- Local-only frontend settings: `LOCAL_FRONTEND_PORT` and `API_PROXY_TARGET` (see `.env.example`); production hosting routes `/api` to the API service.
- Production storefront and API share an origin, so credentialed CORS is enabled only outside production. Clerk controls sign-in session lifetime; configure the desired duration in the Clerk dashboard and serve the app over HTTPS.
- Telegram credentials are server-only; never expose the bot token to browser code.
- Create the bot with Telegram's BotFather, start it in the target chat (or add it to the target group), then configure the bot token and destination chat ID as server secrets.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details

## Admin dashboard (`/admin`)

- Admin login is verified server-side with `ADMIN_PIN` (or `PIN`) and `ADMIN_PASSWORD` (or `PASSWORD`); sessions use `ADMIN_SESSION_SECRET`. Keep all three server-only and never use a `VITE_` prefix.
- Orders tab: time (Damascus), shop, items, total, and a status (new / confirmed / delivered / cancelled).
- Products tab: add / edit / delete / hide products (name, description, ingredients, price, photo, sort order).
- Product categories are stored on each product and selected in the admin editor: `premium` (الممتاز), `top` (توب), and `extra` (إكسترا).
- Products live in the `products` table and are managed through the authenticated Admin Dashboard; the catalogue starts empty. Photos are resized in the browser and served from `GET /api/products/:id/image`.
- The server rebuilds every order line (name + price) from the `products` table on submit; prices sent by the browser are ignored.
- Customers may submit multiple orders, with a server-enforced 60-second cooldown between orders for each signed-in customer.
- The API sends each accepted order to the configured Telegram chat before committing it; delivery failures roll back the saved order and return an error.
- Telegram notifications group items by category and format every product across exactly two lines, including its container/bag/bundle and weight details. Optional section dividers are controlled by the server-only `TELEGRAM_DIVIDER_LINES` setting (defaults to `false`).
- The unauthenticated preview-send endpoint is restricted to local loopback requests in non-production mode and uses the same server-side Telegram credentials.
- Enable local preview delivery only when needed with `TELEGRAM_PREVIEW_ENABLED=true`; it is disabled by default.
- Customers no longer choose a delivery area. The legacy `delivery_area` column is kept nullable.
- After pulling these changes run `pnpm --filter @workspace/db run push` to create `products`, add its category field and `daily_customer_orders.status`, and replace the old per-day unique index with the cooldown lookup index.

## Local run

- See `LOCAL-SETUP.md` (Arabic) for running on a personal machine, env vars (`.env.example`) and admin access.
