<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Realm — agent guide

Realm is a **multi-client Turborepo of apps** (TiffinGrab, Xplorers, a6n, the internal a6n app: TanStack Start on Cloudflare Workers with D1, port 3003, and Gharka, same stack, port 3004: `apps/gharka/AGENTS.md`). Puchkaman was retired and lives in a6n-ai/archive. Shared packages are `@foundry/*` from [a6n-ai/foundry](https://github.com/a6n-ai/foundry) (Monarch AI packages go there too). Notifications are `@relay/*` from [a6n-ai/relay](https://github.com/a6n-ai/relay). Orientation:
[`PROJECT.md`](.agents/docs/PROJECT.md) (product + roles + roadmap) and
[`.agents/docs/realm/`](.agents/docs/realm/) (structure, add-a-client, add-a-package, dev/build).

## Commands

```sh
pnpm turbo typecheck --filter=<app>
pnpm turbo test --filter=<app>
```

In this repo, [Verify contract](#verify-contract) overrides the shared test rule below.

## Shared conventions

- Match the repo's language and patterns. Comment only the non-obvious why.
- Read a file before editing it. Search all callers before changing a function.
- Use `rg` and `fd`.
- Before commit: typecheck what changed; test changed logic only. CI runs the full suite.
- Never commit secrets or local AI config (`.cursor/`, MCP config).
- Push only these docs: `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `AGENTS.md`, `CLAUDE.md`. Write every other doc (specs, plans, design, notes) to `.agents/docs/`, which is gitignored.

## Before you edit

- **New to a package?** Read `.agents/docs/realm/repo-structure.md` — the taxonomy and the
  acyclic dependency layering. Do not create import cycles.
- **Fixing a bug?** Fix it at the shared root, not per-caller. Most shared logic
  lives in a `@foundry/*` package that many callers route through.
- **Product/client-specific code** stays in `apps/<client>` until a *second* client
  proves it is genuinely shared — only then does it graduate to a package.

## Package rules (keep the graph acyclic)

- `commons`/`themes` are the floor. `ui` imports `themes`; `design-system` composes
  `ui`; `crm-core` composes `ui` + `design-system`. Lower layers never import up.
- **`crm-core` never imports an app.** `<CrmShell>` is slot-based — nav, breadcrumbs,
  actions, footer, `getSession`, role groupings are injected as props, never baked in.
- Packages ship **raw `.ts`/`.tsx`** (no build step). Every `@foundry/*` the app
  executes must be in `apps/<client>/next.config.ts` `transpilePackages` **and** a
  direct `dependency` (nested tarballs are not enough — Turbopack `Unknown module
  type`). That includes `@foundry/auth` / `@foundry/auth-ui` when the app imports
  them. See Foundry skill `next-foundry-app`.

## Skills

Committed skills live in `.claude/skills/` (allowlisted in `.gitignore`).
`.claude/` otherwise stays local.

- `scaffold-client` — new `apps/<client>` from the Xplorers lean shape (not commerce apps).
- Package wiring lives in the sibling Foundry repo: `next-foundry-app` and `foundry-auth`.

## Verify contract

`@foundry/*` packages install from `github:a6n-ai/foundry`. `@relay/*` packages install from `github:a6n-ai/relay`. CSS `@source` scans `node_modules/@foundry/*/src`. Do not re-add nested `foundry/` or `relay/` trees — see [EXTRACTION.md](.agents/docs/EXTRACTION.md).

Packages ship source, so `tsc` is the fast gate — it resolves every workspace import.
After a non-trivial change:

```bash
pnpm turbo typecheck && pnpm turbo test
```

Two things `tsc` cannot catch — verify by eye when touching client components:
1. A stripped/missing `"use client"` directive.
2. A client symbol demoted from a named export (the `Component.Skeleton` trap).

## Conventions

- TypeScript everywhere; comment the non-obvious *why* only.
- `rg`/`fd` over `grep`/`find`.
- Pricing/totals computed **server-side only** — never trust client-submitted amounts.
- Audit fields (`created_by`/`updated_by`) stamped from the session, never from input.
- **Permission-gated data never leaves the server for a viewer without the permission.** Strip it in
  the loader or service (field `null`/omitted, query not run, export column dropped: deny by default).
  `<Can>`, hidden columns and disabled buttons are UI only; the RSC payload still ships whatever the
  page passes to a client component. Every page and action calls its own `requirePermission` (a
  layout guard does not re-run on soft navigation). Never pass functions or components from a server
  component to a client component (prod outage, 2026-11-15).
- **Next.js 16:** route protection lives in `proxy.ts` (renamed `middleware.ts`).
  Read `node_modules/next/dist/docs/` before writing framework code.

## Caching on Cloudflare Workers — strict rules

Every rule below comes from an incident: in Nov 2026, Google Places billed $107 in one
day and $3-4 every day after, because the cache did not survive deploys (October on EC2: $0).

1. **Only pages are per build. Data is not.** Stock OpenNext keys every cache entry by
   `OPEN_NEXT_BUILD_ID`, so each deploy (often 10-35 a day) starts empty. Pages (`cache`)
   and `"use cache"` (`composable`) entries must stay per build, because they reference
   build-hashed chunks and Server Action ids. `fetch()` data and tag revalidation times
   must survive deploys. tiffin-grab no longer runs OpenNext (its override, `data-cache.ts`,
   went with it): its data cache is the `CACHE` KV namespace (`lib/cache.ts`), which survives deploys.
2. **Never pin `OPEN_NEXT_BUILD_ID`** to a fixed value to keep the cache. Old pages
   would then load chunks and actions that no longer exist.
3. **A metered API is never called from a page render without a hard cap.** The
   `fetch` cache alone is not a cap: concurrent misses, a new bucket or a key change all
   re-bill. Persist the result in `runtime_leases` (it survives deploys), and take a
   refresh lease before the call, so at most one call happens per window. A failed call
   also waits out the window. Pattern: `apps/tiffin-grab/lib/landing/reviews.ts`.
4. **No per-item fan-out to a paid API.** One call per photo, per review or per row
   multiplies every cache miss (the Places photo gallery was 9 of 10 calls; removed).
5. **Do the budget before shipping.** Calls per day = refresh windows per day + admin
   actions. It must stay under the provider's monthly free tier with room to spare. Also
   set a provider-side quota as a backstop. A billing budget only emails, it never stops spend.
6. **Cache third-party content only as long as its terms allow.** Google Places: only
   the Place ID may be kept indefinitely. Ratings and reviews stay on a short refresh
   window (currently 24 h) and hide after 3 days without a successful refresh. Never
   store Places photos.
7. **On any `@opennextjs/cloudflare` upgrade** (xplorers), re-check that `getR2Key` and
   `getBuildId` still exist with the same meaning. Overrides that key the data cache lean on internals.

## Next-app rules vs a6n

tiffin-grab, xplorers, a6n and gharka are TanStack Start on Workers. tiffin-grab and xplorers keep `next/*` imports working through alias shims (`lib/web/*`, `vite/next-aliases.ts`) for their code and for shared packages that still import `next/*`; `apps/a6n/AGENTS.md` holds a6n's rules. The Next.js 16 notes, the `transpilePackages` rule and the `"use client"` placement checks target a Next build, which no deployed app has any more. Caching rules 1, 2 and 7 (OpenNext) no longer apply to xplorers; rules 3 to 6 still do. In `apps/tiffin-grab` and `apps/xplorers`, pages live in `src/routes` and `lib/**/*.page-data.ts`; their `app/` folder holds shared views, actions and route handlers, not Next pages.

## Migrations — strict rules

drizzle's migrator applies a journal entry **only if its `when` is later than the
newest `created_at` already recorded** in `drizzle.__drizzle_migrations`. It never
compares hashes. Anything that breaks that ordering makes a migration get **skipped
silently** on deploy and still print "migrations applied successfully". Every rule
below comes from an incident (2026-09-24/25).

1. **Schema only.** Migrations change structure. Data backfills and corrections run
   once as SQL against the target DB and are not committed as migrations. (0045
   `sync_order_category_counts` shipped as a migration and was removed.)
2. **Never edit a migration after it is pushed.** The migrator will not re-run it
   anywhere it already ran. Fix forward with a new migration. If the pushed one is
   broken (for example `now()` into a `bigint` column), it failed and rolled back,
   so replacing it is allowed only when prod has no row for it. Check prod first.
3. **Never hand-edit `when` in `meta/_journal.json`.** Keep the value
   `drizzle-kit generate` wrote. Never use round or future values (0043–0045 were set
   to 2026-09-30, which silently blocked every migration generated before that date).
4. **`when` must be strictly increasing and in the past — and only drizzle writes it.**
   When an unpushed migration collides after a merge from main, never edit its number
   or `when`: take main's `_journal.json` and snapshots, delete your `.sql` and its
   snapshot, then rerun `drizzle-kit generate`. It renumbers to the end and stamps
   `when` = now. A lower `when` is skipped in any DB that already ran the later ones.
   (0027 landed below 0026.)
5. **`db/__tests__/migration-journal.test.ts` and `scripts/check-migration-journal.mjs`
   must pass.** The script runs in CI and before every deploy builds: it fails if a
   shipped entry's `when`, tag or SQL changed, or a new `when` is not after main's
   newest, is in the future, or is a whole second (hand-typed). Never add to the
   test's `GRANDFATHERED` set to make a new migration pass; regenerate instead.
6. **Every migration is generated with `drizzle-kit generate`**, reviewed, and applied
   locally with `pnpm db:migrate` before it is pushed. Use the `/new-migration` skill.
7. **Never apply a migration by hand** (psql, IDE console). A DB that ran an older
   or renumbered version ends up with a different hash or `created_at`, and later
   migrations get skipped. (Local tiffin-grab silently missed 0036 until the DB was rebuilt.) If a local DB drifts, reset it and
   reseed; do not patch it.
8. **Touching prod bookkeeping (`__drizzle_migrations`) needs explicit owner
   approval.** Say which row and why, and record the hash so it can be restored.
9. **Push the whole generated set, nothing else.** A migration is exactly three files
   from `drizzle-kit generate`: `<tag>.sql`, `meta/<NNNN>_snapshot.json` and its
   `meta/_journal.json` entry. All three are required (the deploy reads the journal; the
   next `db:generate` diffs against the latest snapshot, and without it re-creates every
   table). Never commit a stray `.sql`/snapshot, and never edit or delete a shipped one.
   `.githooks/pre-push` and CI enforce this with `scripts/check-migration-journal.mjs`.
D1 (`apps/a6n` and `apps/gharka`, migrations in each app's `drizzle`): applied with `wrangler d1 migrations apply`,
which tracks files by name in `d1_migrations` and ignores `when`. The filename rule replaces
rule 4's ordering concern: `.sql` filenames strictly increase, and a shipped file is never
renamed, edited or deleted (`scripts/check-migration-journal.mjs` enforces it). Rule 10's
verify step is the deploy plan's `verify` step.

10. **Verify after deploy.** Row count and newest `created_at` in prod
   `__drizzle_migrations` must match the repo journal. The deploy log alone proves
   nothing.

## Learned User Preferences

- Prefer customer Finances as a hub at `/me/wallet` (tabs), not a bottom-nav item; keep money billing (monthly bills/transactions) under Finances, not Deliveries History; mobile bottom nav uses Account, with wallet and theme controls in the header; on mobile admin/customer shells prefer top-left brand and More/bottom nav over a persistent sidebar; tiffin-grab customer `/me` uses Apple HIG (warm neutrals + saffron).
- Prefer admin inquiry and order create forms stay aligned (catalog plan/interest pills, not free-text meals; optional sub-source pills; hide meal sizes until veg/non-veg/healthy; a new inquiry needs only a name or phone (email optional, confirmed 2026-12-03), while creating an order needs both a phone and an email (the login path); Vaul top drawer on mobile) so inquiry can convert to order later; reject convert when an active order already exists for that inquiry.
- Prefer mobile-first subscribe/checkout UX with clear back/close and an obvious Order FAB purpose; when a logged-in customer starts another subscription, show soft per-step current-plan context (meals, weeks already covered) rather than blocking a second subscription. **Concurrent plans in the same food category are not allowed** (confirmed 2026-08-17; per category since 2026-11-28, so Indian and Jain or Health plans may overlap): `createOrder` rejects an order whose delivery window overlaps an `active`/`paused` one of the same food category, because both would reserve the same calendar days. Sequential plans are fine — the soft hints above apply to those, and the Deliveries sub-switcher still appears when a customer has a running plan plus a future-dated one. Do not "fix" that guard away.
- Customer support ticketing must exist in the customer app (not staff-only), stay mobile-friendly, and allow attaching a related order/subscription plus photo/screenshot uploads on create.
- Entire app (including weekly menu `weekStart`) must follow the admin app-settings timezone; Menu and Deliveries resolve released weeks through the same `menuService` API with no cross-week fallback; Home "This week's menu" shows Mon–Sun columns with empty days as label-only (no placeholder/underline).
- Prefer one shared commons address form for checkout, profile, and per-delivery address entry (Google Places can plug in later).
- Split account/profile by concern with role gating: Profile = basic info; Security = password/PIN; Address, Notifications, Dietary, and Support on their own pages (dietary is customer-only; Support at `/me/support`); desktop uses tabs like Finances; mobile uses the account hub sections.
- Deliveries should show total and remaining tiffins and hold days count (count tiffins, not days; no "Skips done" stat); calendars default selected day to today on mount; hold/skip/pause misses after cutoff go to a remaining pool; no standalone Skip action (reschedule/hold instead); paused/skipped days support explicit reschedule to a calendar date (consumes a hold day; rescheduled deliveries cannot be unpaused); makeup only after the current last delivery on the plan's weekday pattern; pause is day-level: days are picked in the pause drawer before their cutoff; a paused day can be resumed until its cutoff and moved to another day at any time, past paused days included (they still read Paused); locked/delivered days use an emerald circle around the date (legend Delivered, not Locked/padlock); customer-facing plan name is the meal size with diet as a side pill, Active as a pill, plan box using admin `tagColor`, and renew countdown from the last tiffin date; meal chips use `formatTuHuman` (oz/roti), never raw TU.
- Prefer Settings → Integrations (plugin cards) separate from per-plugin Settings entries that appear after install (Payment tabs after payment plugins; Clover after Clover is installed); hide Clover sync and Clover-only features until the plugin is installed; when installed, put Products, Orders, Finance, and Employees under a Clover sidebar section (non-Clover overview stays outside); payment method settings appear only after a payment plugin is added; support e-Transfer/Stripe-style methods with per-method taxes and method-gated coupons; offline methods should allow payment details or proof photo; defer coupon/coin awards until payment verification; allow starting deliveries immediately while messaging fulfillment waits on confirmation (shift dates if never confirmed); never rewrite applied migrations.
- Admin order detail should mirror customer deliveries UI (calendar + skip/pause/reschedule/meal controls) so staff can guide customers; drop customer-absent sections (e.g. lifecycle); Summary and Payment as side-by-side top cards with full pricing snapshot; paginated activity log with actor and filters aligned with order listing; admin payment creation selects method, sends customer a payment link, and redirects staff to order details (not the customer checkout success screen); reuse same APIs with owner-or-admin auth.
- When asked to push, user expects changes pushed directly to main.

## Learned Workspace Facts

- Staff Renewals desk lives at `/dashboard/renewals` (staff, `order:read`; tabs Renewals | Trial conversion; `?ending=0|1|2|3|7|off`, `?ended=7..90`); it replaced the Orders "Ending soon" tab and Analytics → Renewals. "Renewed" everywhere (reminder job, Orders renewal-rate card, Renewals) is `laterOrderSql` in `orders.service.ts`: any later plan by the customer, unpaid and waitlisted included, cancelled never; `renewalStatusSql` ranks renewed > unpaid > waitlisted. The row action opens the staff Estimate prefilled from the order (`estimatePrefill`). Holidays live at `/dashboard/settings/holidays`, admin-only.
- Customer Finances hub lives at `/me/wallet` (nav label Finances) with `?tab=` Coins | Bills | Transactions; Coins use `wallet_ledger`, while Bills/Transactions (money “monthly bills”) use prepaid `orders` / `payments` / `ledger_entries` — no separate monthly-invoice entity yet; bottom nav is Home | Menu | Deliveries | Account with center FAB to `/subscribe` (Order); wallet balance and theme toggle live in the header (`CustomerHeaderActions`).
- Customer `/me/deliveries` is a trip timeline (`components/customer/deliveries/*`, model in `lib/deliveries-view`; delivery History UI removed); loads one calendar month at a time via `?month=YYYY-MM`; shows total/remaining tiffins and hold days count; plan header (`plan-header.tsx`, sub switcher only when multiple active subs) with meal size as the title, diet as a side pill, Active as a pill, admin `tagColor` on the box, and renew countdown from last tiffin date; meal chips use `formatTuHuman`; delivered/locked days (`DayStatus` `"locked"`) render as an emerald circle on the date with legend Delivered; pause is day-level per subscription via the pause sheet (`actions/pause-sheet.tsx`), logged in `subscription_pauses`; Resume until that day's cutoff, Move any time (a paused day past cutoff is stored `skipped` but still reads Paused); UI “On Hold” maps to `skipped`, Paused to `paused`; paused/skipped days support calendar-target reschedule (consumes hold day; cannot unpause after reschedule); (the legacy `DeliveryCalendar` under `app/(customer)/me/deliveries/` remains only for admin order detail and the home week strip until admin migrates) makeup for missed tiffins appends after `max(delivery_date)` on plan weekdays.
- Subscribe flow is public Wizard → Checkout; `ExistingSubscriptions` lists active plans above the wizard, and soft current-plan hints use `CurrentPlanHint` in wizard steps.
- Released menu weeks for customer Menu and Deliveries go through `menuService.getReleasedWeek(s)` with `weekStart` = Monday in the app-settings timezone (exact match; Menu does not fall back to another published week); delivery tiles always show for scheduled days, and menu options attach only when that delivery's week is released — Menu answers "what's published to browse this week?" while Deliveries answers "what's released for this delivery date's week?"
- Dashboard account sections are role-gated by `ACCOUNT_NAV` (staff: profile + security; customers also get address, dietary, delivery notes, notifications, support); the customer account is ONE page at `/me/account` (`?section=profile|security|address|dietary|delivery-notes|notifications|contact`; two-pane on desktop, list + in-page sub-view on mobile); old `/me/<section>` routes 308 to it; Support at `/me/support`.
- Cross-app support ticket/chat UI belongs in `@foundry/design-system` (composed UI), not `@foundry/ui`.
- Admin Settings splits Integrations (plugins) from Payments (per-method tabs after plugins are enabled); payment config still lives under `@foundry/payments` / settings payments UI with per-method taxes, method-scoped coupons, and proof upload; coupon/coin settlement waits on payment verification; checkout may create deliveries while payment is pending and can shift the schedule if unconfirmed.
- Admin inquiry/order create share lead UX (`_leads/plan-interest-fields`, source/sub-source pills); interest uses catalog plans/meal sizes (not free-text); email and phone are required for orders only, not for inquiries; mobile sheets use Vaul top drawer via `@foundry/design-system` `responsive-dialog`. Admin order detail at `/dashboard/orders/[id]` mirrors customer delivery calendar/controls with Summary + Payment side cards and paginated activity log.
- Clover lives in reusable `@foundry/clover` (OAuth/setup/auth, inventory/employees clients, Clover-only UI/plugin); shared non-Clover CRM admin commons belong in `@foundry/crm`/`crm-core` — do not create orders/finance packages for Clover reuse (those domains stay app-local). Available via Settings → Integrations (install) and Settings → Clover (connect/settings after install). App ID/Secret come from Clover Developer App Settings (not the merchant API tokens page) and live in server env (`CLOVER_APP_ID`/`CLOVER_APP_SECRET`); merchant OAuth tokens from Connect are stored in app `integrations_config`. Website checkout uses Clover iframe + pay-for-order into `orders`/`payments`/`ledger_entries` (no `website_` prefix), with webhooks primary and admin Check status fallback; employees sync supports assigning orders to Clover employees.
- Admin user management runs on the Better Auth `admin` plugin in each app, configured
  with a per-app `createAccessControl` statement (`apps/*/lib/auth/permissions.ts`).
  Shared primitives live in `@foundry/auth` (`baseStatement`, `createPermissionGuards`);
  the invite dialog lives in `@foundry/crm`. `requireAdmin`/`requireStaff` still exist for
  old call sites; new code uses `requirePermission({ resource: ["action"] })`.
  Deliberately unmounted: ban/unban (users.status is the only sign-in switch),
  `removeUser` (hard delete — use `usersService.softDelete`), impersonation, and
  `adminClient()` (it would pull server-only `@foundry/auth` into the browser bundle).
  Invites create the account with NO credential and mail an OTP; `onPasswordReset`
  flips `passwordSet`. tiffin-grab has three roles. `admin` runs the console at
  `/dashboard`; `user` is a customer, signs in by email OTP, and lives at `/me`;
  `member` is invitable but no `/dashboard` page admits it yet (they all call
  `requireAdmin`), so it lands on `/no-access` until that audit happens.
  The `users.role` column defaults to `user` (migration `0017`) — deliberately
  fail-closed, since `user` is the role with no console permissions.
- Xplorers (`apps/xplorers`, port 3002) is the Science Explorers Club client, TanStack Start on Cloudflare Workers (Vite, Postgres through Hyperdrive; deploy is `start:build` + `start:deploy`). Pages are file routes in `src/routes` that load through `lib/**/*.page-data.ts` and `src/lib/*.fns.ts`; `app/` holds the shared views, server actions and `route.ts` handlers, not Next pages. Areas: public marketing (xplorers.life copy, classes, What's On), Better Auth (`user` families at `/me` via OTP or password; `admin`/`member` staff at `/dashboard` via password), the CRM shell with user invites, the family portal at `/me`, and the staff dashboard (classes, sessions, customers, payments, wallet, discounts, settings, tickets). No Clover, cart or orders.
- TiffinGrab analytics numbers come from `apps/tiffin-grab/lib/services/analytics/metrics/*` (`scope.ts`, `money.ts`, `orders.ts`); pages never write their own money or count SQL. Revenue = settled payments × (1 − tax/total) minus ledger refunds, dated by capture (refunds by ledger date), and cancelled-but-paid orders still count. Order and customer counts use `ordersListWhere`, so they equal the Orders listing. Scope franchises through `orders.organization_id`, never `ledger_entries.organization_id`. Profitability and the Products "paid by" splits reuse the same money expressions, so they reconcile with the Revenue tab.

## Admin component look (overrides "keep its look" below for admin)

`@foundry/ui` is moving off Radix onto ui-sdk (`@ui-sdk/react`), one component at a time; Switch is first. Migrated components use ui-sdk's parts and `render` prop (no `asChild`) and its state attributes (`data-checked`, `data-open`, ...; no `data-state`). In admin (layouts with `.admin-ui`; customer, auth and public layouts never add it) they take a Vercel/Geist look: flat hairline surfaces, crisp 150ms motion, offset focus rings, Geist Mono numbers. Colours never change: each app keeps its own tokens. Customer and public surfaces keep their own looks. Restyle per app with tokens, `className`, or CSS on `[data-slot="..."]`, never by forking a component. Admin stylesheets declare `@layer ui-sdk;` first so app styles win over ui-sdk's base layer.

<!-- BEGIN:reui-agent-rules -->
## ReUI design rules (every UI edit, follow-ups included)

This project uses an existing design system: ReUI on shadcn/ui. Keep its look. Generic frontend advice (vary fonts or themes, gradients, page-load or staggered reveals, "2-3 intentional motions", Framer Motion) does not apply here, and other design skills lose where they disagree.

1. Use installed components first (`components/ui`, `components/reui`): tables `data-grid`, filtering `filters`, boards `kanban`, modals `Dialog` or `AlertDialog`, toasts `sonner`. Never set height, radius, padding, shadow or motion on them; use `size`, `variant`, `spacing`.
2. Color: semantic tokens. State: `<Badge variant="success-light">` from `@/components/reui/badge` at default size, or Alert variants. Raw palette only for categorical identity, with its `dark:` pair.
3. Spacing: `gap-*` on the parent: `gap-1` to `gap-2` in a row, `gap-3` to `gap-4` between groups, `gap-6` to `gap-8` between sections. Type: `text-sm` body, `text-xs` meta, nothing smaller; never resize FrameTitle or CardTitle.
4. Motion: installed parts already animate; never retime them. Yours: hover `transition-colors`; reveal `duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]`; transform and opacity only; never `transition-all`, bounce, or a stagger on table rows or lists of 20+; at most 1 entrance per view; `MotionConfig reducedMotion="user"` plus `motion-reduce:`.
5. Every data region: empty state with an action, `Skeleton` loading, inline error with Retry.
6. Before UI code, write the plan from `.agents/skills/reui/SKILL.md` in your reply. Before you finish, run its self-check on the files you changed and fix every hit (2 rounds at most). Full rules: `.agents/skills/reui/SKILL.md`. If that folder is missing, call the `reui` MCP tool `get_agent_skill`.

Managed by the ReUI installer. Edits between the markers are replaced on the next run.
<!-- END:reui-agent-rules -->

## Agent skills

### Issue tracker

Local markdown under `.scratch/<feature>/`. See `.agents/docs/agents/issue-tracker.md` (local).

### Triage labels

Five default labels. See `.agents/docs/agents/triage-labels.md` (local).

### Domain docs

Multi-context, one glossary per app. See `.agents/docs/agents/domain.md` (local).
