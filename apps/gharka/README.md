# gharka

TanStack Start on Cloudflare Workers with D1. One Worker, two hosts: the public site, and the signed-in app on `app.`. The domain is not chosen yet, so `wrangler.jsonc` holds placeholder origins and no routes.

```sh
cp apps/gharka/.dev.vars.example apps/gharka/.dev.vars
pnpm --filter gharka db:migrate:local
pnpm --filter gharka dev   # http://localhost:3004 and http://app.localhost:3004
pnpm --filter gharka test
```

## Before merge

`package.json` takes `@foundry/auth` from the sibling worktree (`file:../../../foundry-auth-tanstack/packages/auth`). Replace it with `github:a6n-ai/foundry#path:packages/auth` before merge: CI cannot resolve the local path. It is a copy, so run `pnpm install` again after any edit there.
