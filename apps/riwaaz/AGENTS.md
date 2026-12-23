# riwaaz agent guide

Ribbons & Riwaaz storefront. TanStack Start on Cloudflare Workers + D1 (drizzle through `@foundry/database`), port 3005. Design source: `.agents/docs/designs/riwaaz/` (local, gitignored); its `CLAUDE.md` holds the colour, type and shape rules. Pages use inline styles; only hover, focus and the marquee live in `src/styles.css`.

## Backend

Same stack as `apps/gharka` (read its `AGENTS.md` for the long form): one organisation (slug `riwaaz`) serves the public site and the staff app, every business row carries `organization_id`, and staff sign in with a password (invite-only, `disableSignUp`).

- `src/db/tables.ts` defines tables with the `@foundry/database` factory, `schema.ts` builds them. Change them, then `pnpm db:generate`; apply locally with `pnpm db:migrate:local` (`--env dev`, the same D1 as `pnpm dev`). A shipped migration file is never edited.
- Only `*.fns.ts` files, route files and `src/server.ts` import `cloudflare:workers`; business code takes `db` or `env`. Zod schemas live in `schemas.ts`; server functions validate with `validate()` and guard with `read`/`refusing`/`open` from `lib/guarded.fns.ts`. `requireActor` resolves the signed-in staff member, their organisation and permissions.
- Modules: `auth` (Better Auth organization plugin with teams and dynamic roles, D1 rate limits), `team` (members and invites), `roles`, `organization` (details), `lead-sources`, `enquiries` (public form + staff pipeline: stages, notes, owner, follow-ups), `catalog` (categories and products; prices are paise, null means made to order), `mail` (Relay in production, console or memory elsewhere).
- Permissions are in `lib/auth/permissions.ts`: `enquiry`, `catalog`, `settings` plus Better Auth's member, team and role statements. Members work enquiries and read the catalogue; owners and admins change the catalogue and lead sources.
- First owner: `pnpm seed:local --org "Ribbons & Riwaaz" --email x@y.z --name "Name"` (local D1; `--remote` is for an owner to run). Without the `riwaaz` organisation the public form refuses to save.
- The public enquiry form and shop reads are open: a honeypot field is the only spam check. Add Turnstile before launch.
- Staff console: on an `app.` host `/x` maps to the route `/app/x` (`src/lib/hosts.ts`, `rewrite` in `src/router.tsx`); `src/server.ts` answers 404 for `/app/*` and `/api/auth/*` on the public host. Staff pages are `src/routes/app/staff/*`, built from `@foundry/ui/admin/*`; they load `src/staff.css` (Tailwind) and take `.admin-ui`. The storefront keeps `styles.css` with inline styles and no Tailwind. Local: `http://app.localhost:3005` with `BETTER_AUTH_URL=http://app.localhost:3005` (set for `env.dev`).
- Secrets `BETTER_AUTH_SECRET` and `RELAY_API_KEY` come from the account Secrets Store (`RIWAAZ_BETTER_AUTH_SECRET`, `RIWAAZ_RELAY_API_KEY`); locally from `.dev.vars` (copy `.dev.vars.example`; mail is `console` in dev). The `database_id` in `wrangler.jsonc` is a placeholder until an owner runs `wrangler d1 create riwaaz`. Agents never run remote wrangler.
