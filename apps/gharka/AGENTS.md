# gharka agent guide

TanStack Start on Cloudflare Workers + D1. Skills to load for framework work:

- `node_modules/@tanstack/react-start/skills/react-start/SKILL.md`
- `node_modules/@tanstack/react-router/skills/react-router/SKILL.md`

## Hosts

`src/lib/hosts.ts` is the only place that knows the split. On an `app.` host the router maps `/x` to the route `/app/x` (`rewrite` in `src/router.tsx`), so app pages live under `src/routes/app/` and public pages under `src/routes/_public/`. `/api/*`, `/_serverFn/*` and assets are never rewritten. `src/server.ts` answers 404 for `/app/*` and `/api/auth/*` on the public host. Server functions are reachable on both hosts: each one checks its own session and permission. A `<Link>` only targets its own host's routes (`/app/...` on the app host, `_public` routes on the public host); a link to the other host is a plain `<a>` built from `PUBLIC_URL` or `BETTER_AUTH_URL`.

## Server and client rules

- Only `*.fns.ts` files, route files and `src/server.ts` import `cloudflare:workers`. Business code takes `env` or `db` as a parameter so tests can pass `env` from `cloudflare:test`. Exception: `src/lib/auth/index.ts` may import `waitUntil`.
- Zod schemas live in `schemas.ts` files, not as top-level constants in route or server-function files.
- Build the Drizzle `db` per call from `env`; never hold it in a module.

## Catalogue and menus

- Vegetarian rules: `src/lib/catalog/veg.ts`, run on every write that can break one; `mealFor` repeats the plan rules on read.
- Dishes, recipes and meal sizes: `src/lib/catalog/service.ts`. Portion and gram formulas: `src/lib/kitchen/nutrition.ts`.
- Weekly menus and the day list: `src/lib/menu/service.ts`; which dish an order gets: `src/lib/menu/meal-for.ts`.
- Meal times: customers and staff pick them per order. Which picks are valid and what they cost: `src/lib/orders/meal-pick.ts`, where the rule is a `PickRule` (fewest meals, fewest main meals; saved in the kitchen settings JSON, read by `pickRule`, defaults 2 and 1, carried to the browser on each `SellableMealSize.rule`) (a pick costs the meal size's base price times its share of the size's meals, by amount, to the dirham). Catalog > Meal times holds labels, order, active and main; Settings > Kitchen holds the daily costs (costing only, not in any price), the menu cycle and the meal-pick minimums.
- Workbook: `scripts/import-kitchen.ts` loads an empty catalogue only. Settings > Import workbook (`src/lib/import/service.ts`, owners only, type REIMPORT) can be run again: all or nothing, it replaces the catalogue and everything made from it in the app, meal times included, and deletes orders, their payment records and menus. It is refused once money has been received or while a card link could still be paid.
- A catalogue imported before meal times sells no meal size and its orders cook nothing: an owner reimports straight after the deploy (money received or an open card link blocks it).

## Delivery map

Dispatch > Delivery map draws the day's stops with points from Caravan (binding `CARAVAN`, key in Settings > Plugin marketplace > Caravan, sealed in `integrations_config`). Opening it only reads; **Find addresses** (`sendDay` in `src/lib/caravan/day-map.ts`) sends each stop's address, date and time, never a name or phone, because Caravan's lookup is billed. Needs `customer:read`.

## Notifications

Customer email goes through `relay_outbox`; `emailStmt` writes the row in the caller's batch. Queue `gharka-outbox` is only a wake-up signal (a send after each POST, delayed retries, DLQ `gharka-outbox-dlq`); the claim statement in `forwardOutbox` keeps delivery exactly once, and the cron is the sweeper. Both queues must exist in the account before a deploy. Wording lives in `notification_templates` (built-in text and variable lists in `src/lib/notify/templates.ts`); reminders run from the cron (`queueReminders`) and are off until staff set days.

## Uploaded pictures

Staff upload a picture for a dish, plan or promotion (`ImageField`, `POST /api/files/upload`) into the `FILES` R2 bucket `gharka-files`. Key: `<prefix>/<nanoid>/<sanitized-name>`, with `public/` in front for public files (`src/lib/files/store.ts`). The prefix (`dishes`, `plans`, `promotions`) names the permission needed to upload. The image column stores the same-origin path `/api/files/<key>`, and `GET /api/files/$` serves it: `public/` keys to anyone with a year of cache, any other key to signed-in staff only. A plan photo is drawn by `PhotoPlate` (set into our brass plate), a dish photo by `RoundPicture`; `Plate` is only for our own cutouts. Every plan except the four built-in ones needs a photo (`photo_required` in `src/lib/catalog/service.ts`). Schemas accept that path or an `https://` link (`src/lib/files/schemas.ts`). `pnpm images:migrate` copies old `https://` links into the bucket (dry run unless `--apply`, local unless `--remote`; an owner runs the remote one).

## Not applicable here

The repo-level ReUI block does not apply: the UI uses `@foundry/ui` (ui-sdk) only; staff pages take the admin kit from `@foundry/ui/admin/*`. Staff pages (`/app/staff/*`) take the `.admin-ui` class (`ADMIN_LOOK` in `src/routes/__root.tsx`); the sign-in pages (login, forgot-password, set-password) wear the website's look with no body class, and customer and public pages never take `.admin-ui`.

## Secrets

Production secrets live in the account Secrets Store (`secrets_store_secrets` in `wrangler.jsonc`, names `GHARKA_*`), set by an owner in the dashboard; no script or agent sets them. Read every secret through `readSecret()` (`src/lib/secrets.ts`). `env.dev` and `env.test` bind no store, so `.dev.vars` and the vitest bindings supply readable test values.

Agents never run remote wrangler.
