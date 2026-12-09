# Playwright E2E — Realm / tiffin-grab

## Unit vs E2E (use both)

| Layer | Tool | Command | Use for |
|-------|------|---------|---------|
| **Unit / component** | Vitest + Testing Library | `pnpm --filter tiffin-grab test` | Services, pricing, Zod schemas, form logic, isolated UI |
| **Browser E2E** | Playwright (`e2e/`) | `pnpm --filter tiffin-grab test:e2e` | Every feature *surface* + critical user journeys in a real browser |

Playwright is **not** a unit-test runner. Prefer Vitest for pure logic; add a Playwright case when the bug only shows up in the browser (routing, auth, dialogs, drawers, full pages).

## Prerequisites

1. App: `pnpm --filter tiffin-grab start:dev` (:3001)
2. Seeded users (`scripts/reseed-e2e-users.ts`):
   - Admin: `info@foodmonks.ca` / `AdminDev123!`
   - Customer: `customer@tiffingrab.ca` / `Customer123!`
3. Optional: `E2E_BASE_URL`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`, `E2E_CUSTOMER_EMAIL`, `E2E_CUSTOMER_PASSWORD`

## Commands

```bash
# Install browsers once
pnpm --filter tiffin-grab exec playwright install chromium

# All E2E projects (public + admin + customer)
pnpm --filter tiffin-grab test:e2e

# Surfaces
pnpm --filter tiffin-grab test:e2e:public
pnpm --filter tiffin-grab test:e2e:admin
pnpm --filter tiffin-grab test:e2e:customer

# Filter
pnpm --filter tiffin-grab test:e2e -- --grep "New inquiry"

# UI mode / HTML report
pnpm --filter tiffin-grab test:e2e:ui
pnpm --filter tiffin-grab exec playwright show-report e2e/playwright-report
```

Route registries also have a Vitest check: `e2e/__tests__/routes.registry.test.ts` (runs with `pnpm test`).

## Against the built Worker (what CI runs)

```bash
export DATABASE_URL=postgres://ci:ci@localhost:5499/tiffin_baseline   # name must end _ci or _baseline
pnpm --filter tiffin-grab test:e2e:setup
E2E_PREVIEW=1 pnpm --filter tiffin-grab test:e2e
```

`E2E_PREVIEW=1` makes Playwright run `pnpm start:build` and serve the Worker with `pnpm start:preview` on :8788 (`wrangler.start.jsonc`), against the disposable database; every project, and the `start/` specs, run against it. CI runs this only when `apps/tiffin-grab/**` or the lockfile changes, and it is a warning: a red run does not block a merge or a deploy.

Needs `apps/tiffin-grab/.dev.vars` (gitignored) with `BETTER_AUTH_URL=http://localhost:8788`, `REALTIME_URL=http://localhost:9`, and random `BETTER_AUTH_SECRET`, `INTEGRATIONS_ENCRYPTION_KEY` and `FILES_URL_SIGNING_SECRET` (without the last, uploads fall back to on-disk storage, which a Worker cannot write: payment screenshots fail). Put no provider keys in it.

## Layout

```
e2e/
  playwright.config.ts       # projects: setup-*, public, admin, customer, and start (preview only)
  fixtures.ts                # shared test + desktop viewport
  auth.setup.admin.ts
  auth.setup.customer.ts
  helpers/                   # assert, auth
  pages/                     # page objects (AdminShell, LeadSheet, LoginPage, …)
  public/                    # marketing + auth smoke + flows
  admin/                     # CRM routes + create flows
  admin/holidays.spec.ts     # (Settings → Holidays) declare/rename/remove a holiday: banners, the customer's closed day and extra day, cleanup
  customer/                  # /me/* routes + flows
  start/                     # what only the TanStack Worker does (front door, cookies, exports, inbound webhooks); preview only
  __tests__/                 # Vitest on route registries
  .auth/                     # storage state (gitignored)
```

## Adding coverage for a new feature

1. **Smoke**: add the route to `admin/routes.ts`, `public/routes.ts`, or `customer/routes.ts`.
2. **Journey**: add a case in `*/flows.spec.ts` (or a new `*.spec.ts`).
3. Prefer role/label selectors; reuse page objects under `pages/`.
4. Put pure logic assertions in Vitest under `lib/**/__tests__` or next to the component — not in Playwright.

## Stripe (sandbox only)

Stripe specs skip unless `STRIPE_E2E=1`. They need a connected Stripe test account (Card enabled) and webhook forwarding:

```bash
stripe listen --forward-to localhost:3001/api/webhooks/stripe &
STRIPE_E2E=1 pnpm --filter tiffin-grab test:e2e:customer -- e2e/customer/stripe.spec.ts
# reconcile spec: stop `stripe listen` first, then
STRIPE_E2E=1 STRIPE_E2E_NO_WEBHOOK=1 pnpm --filter tiffin-grab test:e2e:admin -- e2e/admin/stripe-reconcile.spec.ts
```

See the local Stripe runbook (not in the repo).

## Skipped on purpose

No spec is marked `fixme`. Four kinds of skip remain, each by a precondition the seed does not meet:

- `customer/stripe.spec.ts` (4 tests): needs `STRIPE_E2E=1`, a connected Stripe test account and `stripe listen`. CI runs them through `e2e/run-stripe.sh` when the repository has the secrets `STRIPE_TEST_SECRET_KEY` and `STRIPE_TEST_PUBLISHABLE_KEY` (test mode only; the script refuses live keys). `admin/stripe-reconcile.spec.ts` stays manual: it needs webhooks stopped.
- `customer/deliveries-ux.spec.ts` "a trial plan has no Pause": the e2e customer is not on a trial.
- `customer/deliveries-ux.spec.ts` "make-up sheet opens": the e2e customer owes no make-up (needs a day missed after its cutoff).
- Conditional skips inside `deliveries-ux`: the pause limit used up on the plan, or a first trip already past its cutoff.

`customer/move-smoke.spec.ts` and `admin/labels-after-move.spec.ts` move trips of the seeded plan (Monday and Thursday of its second week), so run them on a freshly seeded database (`pnpm test:e2e:setup` after dropping the old one). CI always does.

Seeded plan days that specs change (each has one owner, so specs can run in any order):

| Day (from the plan start, a Monday) | Spec that changes it |
| --- | --- |
| Monday of week 2 | `customer/move-smoke.spec.ts` (moves it to the Tuesday after the plan) |
| Tuesday of week 1 | read only by `customer/edit-meal-side-swaps.spec.ts` |
| Thursday of week 2 | `admin/labels-after-move.spec.ts` (moves it to the Thursday after the plan) |

The plan starts the Monday after next Monday, so none of these days is past its cutoff whatever weekday the suite runs on. Setup writes the start to `e2e/.auth/seed.json`, which the specs read.
