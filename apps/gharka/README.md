# gharka

TanStack Start on Cloudflare Workers with D1. One Worker, two hosts: the public site, and the signed-in app on `app.`. For now it uses `gharka.a6n.ai` and `app.gharka.a6n.ai`, until Gharka has its own domain.

```sh
pnpm --filter gharka test
pnpm --filter gharka build
```

`wrangler.jsonc` is a test stub with dummy ids. Deployment and production configuration are private.

## Before merge

`package.json` takes `@foundry/auth` from the sibling worktree (`file:../../../foundry-auth-tanstack/packages/auth`). Replace it with `github:a6n-ai/foundry#path:packages/auth` before merge: CI cannot resolve the local path. It is a copy, so run `pnpm install` again after any edit there.
