---
name: scaffold-client
description: >
  Scaffold a new Realm client app under apps/<client> (TanStack Start on
  Cloudflare Workers, Vite, Better Auth, Foundry CRM). Use when adding a client,
  cloning Xplorers, creating apps/*, or when the user says scaffold, new app,
  new client, or worktree for a client. Do not copy Clover/commerce. Pair with
  the Foundry skill foundry-auth.
---

# /scaffold-client

Lean copy of **`apps/xplorers`**, not TiffinGrab. Product features
come later. Shared packages stay in Foundry (`@foundry/*`) and Relay (`@relay/*`).

If the current tree has unrelated dirty work, **create a git worktree** first
so that WIP stays untouched.

For dependencies, Vite and CSS, follow `apps/xplorers`. For Better Auth, follow
`foundry-auth` in the sibling `foundry` repo under `.claude/skills/`. Where it differs from
`apps/xplorers`, which is on Postgres and keeps `next/*` aliases, follow
`apps/xplorers`.

## Shape

| Surface | Path | Role |
|---|---|---|
| Public marketing | `/`, `/about`, … | anonymous |
| Family / customer | `/me`, `/signup` | `user` |
| Staff CRM | `/dashboard` | `admin`, `member` |
| Auth | `/login`, `/forgot-password`, `/set-password`, `/no-access` | mixed |

Routes live in `src/routes`, their server functions in `src/lib/*.fns.ts`. The
`app/` folder holds shared views, actions and route handlers, not pages.

`apps/*` is already a pnpm workspace glob — do not edit `pnpm-workspace.yaml`
unless adding a package (packages do not live in Realm).

## Do

1. Copy the tracked files of `apps/xplorers` → `apps/<slug>` (no `.env.local`,
   `.wrangler` or `dist`). Rename package `"name"`, port, DB name, brand org
   code, `.env.example`, `.dev.vars.example`, seed emails.
2. In `wrangler.production.jsonc`, replace the Worker `name`, `routes`, the
   `WORKER_SELF_REFERENCE` service, the Hyperdrive id and `vars` before any
   deploy. Left as copied, a deploy overwrites the live Xplorers Worker.
3. Replace every Xplorers/xplorers.life string. Keep brand constants in
   `lib/brand.ts` (client-safe) and metadata in `lib/seo.ts`.
4. Start the database from one `db/migrations/0000_baseline.sql` that includes
   `next_id()` / `current_app_id()` — **drizzle-kit does not emit them**, so
   splice them back in if a generate drops them. Follow the migration rules in
   the root `AGENTS.md`.
5. Wire CI and deploy: the typecheck `--filter` and a build job in
   `.github/workflows/ci.yml`, deploy files in the private deploy repository
   modelled on Xplorers, the app table in the root `README.md`, and
   `konsistent.json` where it names apps.
6. `createdb`, migrate, seed admin (`passwordSet: false`) + brand org.
7. Verify: `pnpm turbo typecheck --filter=<slug>...`, `pnpm --filter <slug> test`
   and `pnpm --filter <slug> start:build`. Browser: public pages, staff
   first-login password gate, family signup → `/me`, customer hitting
   `/dashboard` → `/me`.

Full file checklist: [references/checklist.md](references/checklist.md)

## Do not

- Copy Clover, Uber Eats, cart, products, orders, or brutalism.
- Put product-specific code in `@foundry/*` until a *second* client needs it.
- Add `next.config.ts`, `proxy.ts` or `middleware.ts`: there is no Next runtime.
  Gate layouts in the route's `beforeLoad`, and make each server function check
  access itself, because `beforeLoad` skips the gate on a preload.
- Rewrite an applied migration.
- Enable Better Auth `/sign-up/email` or email-otp auto-create. Keep
  `disableSignUp: true` on **both** plugins; customers use a custom
  `signUpCustomer` action.
- Rely on nested `@foundry/*` packages such as `@foundry/realtime`: anything a
  client component executes must be a **direct** dependency.
- Land members on `/no-access` if `/dashboard` already admits `member`.
- Commit unless asked. When pushing, this repo’s preference is **main**.
