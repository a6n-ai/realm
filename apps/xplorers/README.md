# Xplorers

Realm client for [xplorers.life](https://xplorers.life/) — Science Explorers Club.

Same login as TiffinGrab (`user`, `admin`, `member`) on Better Auth.

## Local

```bash
cp apps/xplorers/.env.example apps/xplorers/.env.local
# set BETTER_AUTH_SECRET (openssl rand -base64 32)

pnpm install
pnpm --filter xplorers db:migrate   # local D1 in .wrangler/state
SEED_ADMIN_PASSWORD='...' pnpm --filter xplorers exec tsx db/seed-admin.ts
pnpm --filter xplorers exec tsx db/seed-brand-org.ts
pnpm --filter xplorers start:dev   # http://localhost:3002 (TanStack Start, Vite)
```

Without SES configured, OTP codes print in the server log (development).

| Role | Home |
|------|------|
| `admin` / `member` | `/dashboard` (password; invited members set one on first login) |
| `user` | `/me` (password or emailed code; `/signup` creates the account) |

## Build and preview

```bash
NEXT_PUBLIC_SITE_URL=https://xplorers.a6n.ai pnpm --filter xplorers start:build
pnpm --filter xplorers start:preview   # http://localhost:8789
pnpm --filter xplorers test   # each test file gets its own in-memory D1
```

A build reads `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_BETTER_AUTH_URL` from the shell environment only, never from `.env.local`; leave the auth one unset for same-origin sign-in (CI does the same). A missing site url fails the build.

Sign-in in preview needs `BETTER_AUTH_URL=http://localhost:8789` in `dist/server/.dev.vars`; see `.dev.vars.example`. Deploys run from `.github/workflows/deploy-xplorers-workers.yml` on push to main.
