# Realm

A multi-client CRM and subscription platform. Realm is a Turborepo of **apps**, one per client. Shared packages are `@foundry/*` from [a6n-ai/foundry](https://github.com/a6n-ai/foundry) (Monarch AI packages go there too). Notifications are `@relay/*` from [a6n-ai/relay](https://github.com/a6n-ai/relay).

## Apps

| App | Folder | Dev port | Status |
|---|---|---|---|
| TiffinGrab | [`apps/tiffin-grab`](apps/tiffin-grab) | 3001 | Live at app.tiffingrab.ca: subscriptions, deliveries and OptimoRoute dispatch, payments (Stripe, e-Transfer), staff CRM and analytics |
| Xplorers | [`apps/xplorers`](apps/xplorers) | 3002 | Marketing site, auth, classes and pricing |
| a6n | [`apps/a6n`](apps/a6n) | 3003 | Inquiry CRM for a6n's sales team |
| Gharka | [`apps/gharka`](apps/gharka) | 3004 | Public site and signed-in app, at gharka.a6n.ai and app.gharka.a6n.ai |

Puchkaman was retired and lives in [a6n-ai/archive](https://github.com/a6n-ai/archive).

## Quick start

On a local machine, keep Foundry and Relay as **sibling** clones (not inside Realm):

```bash
./scripts/setup-local-siblings.sh --install
# opens ~/a6n-ai/{realm,foundry,relay} and ~/a6n-ai/a6n-ai.code-workspace
```

Then in `realm`:

```bash
pnpm install          # pnpm@11.25.0 (packageManager)
pnpm --filter tiffin-grab start:dev   # one app; the others also have a `dev` script
```

Open [http://localhost:3001](http://localhost:3001). `pnpm dev` starts the apps that have a `dev` script (xplorers, a6n and gharka).

## Verify a change

```bash
pnpm turbo typecheck && pnpm turbo test   # tsc is the fast gate: packages ship raw TS
pnpm konsistent                           # repo conventions (file and export naming)
```

Scope to one app or package with a filter, for example `pnpm turbo typecheck --filter=tiffin-grab...`.

Database tests need a test database. Never point Vitest at your dev database; in TiffinGrab run it as `env -u DATABASE_URL pnpm exec vitest run <path>`.

## Database migrations

Migrations are generated with `pnpm db:generate` (drizzle-kit) and applied with `pnpm db:migrate`, run inside the app folder; they change schema only, never data. The rules (journal ordering, no hand edits, prod checks) are in [AGENTS.md](AGENTS.md#migrations--strict-rules), and `scripts/check-migration-journal.mjs` enforces them in CI and before every deploy.

## Repo map

- **[AGENTS.md](AGENTS.md)**: package layering rules, the verify contract, migration rules and ReUI design rules. Read `apps/*/node_modules/@tanstack/*/skills/` before writing framework code.
- **`apps/<client>`**: one TanStack Start app per client. Client-specific code stays here until a second client needs it.
- **`deployment/`**: production, local, Cloudflare, DNS, email and CDN configuration.
- **`scripts/`**: setup and CI checks.
- **`.claude/skills/`**: committed agent skills (for example `scaffold-client`).

## Stack

Turborepo + pnpm · TanStack Start (Vite) on Cloudflare Workers · React 19 · TypeScript · Tailwind v4 + shadcn/ui and ReUI · better-auth · Drizzle ORM on PostgreSQL or Cloudflare D1 · Vitest + Playwright.

## License

Realm is dual-licensed:

- [Server Side Public License v1](LICENSE) (SSPL-1.0).
- A commercial license, available on demand for anyone who cannot accept the SSPL. Email hrithikraj1997@gmail.com.

Shared UI and data packages live in [a6n-ai/foundry](https://github.com/a6n-ai/foundry) under Apache 2.0. Notifications live in [a6n-ai/relay](https://github.com/a6n-ai/relay), also SSPL-1.0 or commercial. Importing Foundry does not relicense Foundry.
