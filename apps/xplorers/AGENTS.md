<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Stack

TanStack Start on Cloudflare Workers (Vite), one Worker `xplorers` configured by `wrangler.production.jsonc`. Dev `pnpm start:dev` (:3002), build `pnpm start:build` (needs `NEXT_PUBLIC_SITE_URL`; `vite dev` defaults to `http://localhost:3002`), preview `pnpm start:preview` (:8789, runs the built `dist/server/wrangler.json`), deploy `pnpm start:deploy`. There is no Next runtime in the build. `next.config.ts`, `open-next.config.ts`, `wrangler.jsonc`, `proxy.ts` and the `cf:*`/`next build` scripts are deleted; a rollback is `wrangler rollback` or a full revert of the cutover PR (`deployment/cloudflare/README.md`). The `next` package stays only because shared `@foundry`/`@relay` packages and typecheck still resolve `next/*` types.

`next/*` imports (most of the app, and the shared packages) resolve to `lib/web/*` in the build and in vitest (`vite/next-aliases.ts`); `@/lib/web/*` can be imported directly. `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_BETTER_AUTH_URL` are inlined by a Vite `define` in `vite.config.mts` (Vite does not inline `NEXT_PUBLIC_*` itself); `vite build` fails without a site url and takes both values from the shell environment only (`vite/public-env.ts` pins them; `.env.local` is ignored for a build, the auth url defaults to empty = same-origin), so a manual deploy cannot ship localhost canonicals or auth.

Pages live in `src/routes` (file routes) and load through `lib/**/*.page-data.ts` and `src/lib/*.fns.ts` (every `createServerFn` handler starts with a guard). The `app/` folder is not a Next app: it holds the shared views, server actions, error screens and `route.ts` handlers that the routes import. `src/__tests__/no-next-pages.test.ts` fails if a `page`/`layout`/`loading`/`error` file or an async server component comes back. The front door (org header, redirects, `no-store`) is `lib/routing/front-door.ts`, run from `src/start.ts`.

Preview sign-in: `.dev.vars.example` has the recipe (set `BETTER_AUTH_URL=http://localhost:8789` in `dist/server/.dev.vars`; `start:preview` already passes `--local-upstream localhost:8789`, without which Better Auth answers `INVALID_ORIGIN`). Point `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` at a disposable Postgres.
