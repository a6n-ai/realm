import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getDb } from "../../db/client";
import * as schema from "../../db/schema";
import type { Env } from "../../env";
import { readSecret } from "../secrets";

// Staff only: there is no public sign-up. The first owner is created outside the app (see AGENTS.md).
export async function createAuth(env: Env) {
  return betterAuth({
    appName: "Ribbons & Riwaaz",
    baseURL: env.BETTER_AUTH_URL,
    secret: await readSecret(env.BETTER_AUTH_SECRET),
    database: drizzleAdapter(getDb(env), { provider: "sqlite", schema }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    // Cloudflare sets cf-connecting-ip itself, so a client cannot choose its own bucket.
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 100, customRules: { "/sign-in/email": { window: 600, max: 10 } } },
    // Last, as better-auth requires: it writes Set-Cookie through TanStack's response.
    plugins: [tanstackStartCookies()],
  });
}

export async function requireStaff(env: Env, headers: Headers) {
  const session = await (await createAuth(env)).api.getSession({ headers, query: { disableCookieCache: true } });
  if (!session) throw new Response("Unauthorized", { status: 401 });
  return session.user;
}
