## Stack

TanStack Start on Cloudflare Workers (Vite). Dev `pnpm start:dev` (:3001), build `pnpm start:build`, production build `pnpm start:build:production`. App code imports `@/lib/web/*` (navigation, link, headers, cache, server, image, dynamic, error, font, metadata). `next/*` resolves to the same modules, in the build and in vitest, only for shared packages (`vite/next-aliases.ts`); remove that alias once Foundry/Relay are framework agnostic. There is no Next runtime.

Pages live in `src/routes` (file routes) and load through `lib/**/*.page-data.ts` and `src/lib/*.fns.ts`. The `app/` folder is not a Next app: it holds the shared views, server actions, `loading`/`error` screens and `route.ts` handlers that the routes import. Edit a page in its route and loader; there is no Next page to port a change from.

## Local dev: queued emails

`pnpm start:dev` has no outbox listener or Queue consumer. To send queued emails locally, call `POST /api/cron/notifications?mode=tick` with the `CRON_SECRET` bearer.

`EMAIL_VIA_RELAY=1` (queue mail to Relay through the `RELAY` binding) is unsupported locally: there is no Relay binding off Workers, so forwarding fails. Leave it unset in dev and tests.

## ui-sdk

Before using ui-sdk, follow the `ui-sdk` skill if it's installed, and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.
