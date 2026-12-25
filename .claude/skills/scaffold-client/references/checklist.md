# Scaffold checklist

Gold original: `apps/xplorers`. Diff against it after the rename pass.

## App package

- `package.json` — `"name": "<slug>"`; a port no other app uses in `dev` and `start:dev` (xplorers is 3002), and in `start:preview`
- `.env.example` + `.env.local`, `.dev.vars.example` (never commit secrets)
- `vite.config.mts` — TanStack Start, Cloudflare, Tailwind and React plugins; the `next/*` aliases from `vite/next-aliases.ts`
- `wrangler.production.jsonc` — own `name`, `routes`, `WORKER_SELF_REFERENCE` service, Hyperdrive id, `vars`
- `app/globals.css`, `app/crm.css` — `@source` of `node_modules/@foundry/*/src`; brand tokens; `.crm-app` for admin
- `src/router.tsx`, `src/start.ts`, `src/server.ts` — copied; `src/routeTree.gen.ts` is generated, do not edit it
- `src/routes/dashboard/route.tsx`, `src/routes/me/route.tsx` — `beforeLoad` gates

## Auth (see Foundry `foundry-auth`)

- `lib/auth/index.ts` — `appName`, dedicated plugin imports, `disableSignUp` on email+password **and** emailOTP, `ipAddressHeaders` from `trustedIpHeaders()` (`cf-connecting-ip`), database `rateLimit` storage on Workers, `freshAge: 60 * 60`, `revokeSessionsOnPasswordReset`, `onPasswordReset` → `passwordSet: true`
- `lib/auth/client.ts` — `emailOTPClient` from `better-auth/client/plugins`
- `lib/auth/permissions.ts` — `baseStatement` + `createAccessControl` from `@foundry/auth`
- `lib/auth/session.ts` / `landing.ts` / `guards.ts`, and `src/lib/guarded.ts` for server functions
- Auth UI wrappers in `components/auth/` wrapping `@foundry/auth-ui`
- Dashboard account and `/me/account` both import those wrappers
- Custom `signUpCustomer` for `user` role; staff invited via `@foundry/crm` `UserInviteDialog`

## Data

- Schema: `app`, `users`, `account`, `session`, `verification`, `organization`, `member`, `invitation`, `audit_log`
- `db/migrations/0000_baseline.sql` must include `next_id()`, `current_app_id()` and the sequence they use
- `db/seed-admin.ts`, `db/seed-brand-org.ts`
- Users `role` defaults to `user` (fail-closed)

## Surfaces

- Marketing: `/`, plus whatever public pages the brief needs
- CRM: `CrmShell` slots only — nav, breadcrumbs, brand, actions, bottom nav injected
- Customer: `/me` home + `/me/account`
- Loading states through the route's `pendingComponent`

## Repo docs / CI

- `.github/workflows/ci.yml` — typecheck `--filter=<slug>`, plus a build job like the xplorers one
- `.github/workflows/deploy-<slug>-workers.yml`, modelled on `deploy-xplorers-workers.yml`
- App table in the root `README.md`; app `README.md`, `AGENTS.md`, `CLAUDE.md`
- `konsistent.json` where it names apps

## Verify

```bash
pnpm turbo typecheck --filter=<slug>...
pnpm --filter <slug> test
NEXT_PUBLIC_SITE_URL=https://<host> pnpm --filter <slug> start:build
```

Browser, not only a screenshot: public page, admin first login, dashboard users invite, family signup, customer `/dashboard` redirect.
