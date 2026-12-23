# riwaaz agent guide

Ribbons & Riwaaz storefront. TanStack Start on Cloudflare Workers + D1 (drizzle, plain `sqlite-core`), port 3005. Design source: `.agents/docs/designs/riwaaz/` (local, gitignored); its `CLAUDE.md` holds the colour, type and shape rules. Pages use inline styles; only hover, focus and the marquee live in `src/styles.css`.

## Backend

- `src/db/schema.ts`: Better Auth tables (singular names) and `enquiries`. Change it, then `pnpm db:generate`; apply locally with `pnpm db:migrate:local` (uses `--env dev`, the same D1 as `pnpm dev`).
- Only `*.fns.ts` files, route files and `src/server.ts` import `cloudflare:workers`; business code takes `db` or `env` as a parameter. Zod schemas live in `schemas.ts`; server functions validate with `validate()`.
- Auth is staff only (`emailAndPassword`, `disableSignUp`). `requireStaff` guards every staff server function. No owner exists yet: create one outside the app before building the staff pages.
- The enquiry form is public and unthrottled: a honeypot field is the only spam check. Add Turnstile before launch.
- Secret `BETTER_AUTH_SECRET` comes from the account Secrets Store (`RIWAAZ_BETTER_AUTH_SECRET`); locally from `.dev.vars` (copy `.dev.vars.example`). The `database_id` in `wrangler.jsonc` is a placeholder until an owner runs `wrangler d1 create riwaaz`. Agents never run remote wrangler.
